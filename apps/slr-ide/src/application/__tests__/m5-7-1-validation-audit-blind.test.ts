import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createManualRecord } from '@/application/use-cases/manual-and-v1-import-use-cases';
import { createProject } from '@/application/use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '@/application/use-cases/protocol-use-cases';
import { executeStage1RunStep } from '@/application/use-cases/run-executor-use-cases';
import { startStage1Run } from '@/application/use-cases/run-use-cases';
import {
  drawAuditSample,
  getValidationWorkbench,
  submitSampleBlindDecision,
} from '@/application/use-cases/validation-use-cases';
import { createContainer, type AppContainer } from '@/infra/container';
import React from 'react';
import ReactDOMServer from 'react-dom/server';
import { ValidationBlindReaderPane } from '@/ui/screens/ValidationBlindReaderPane';
import { ValidationSampleMembersList } from '@/ui/screens/validation/ValidationSampleMembersList';

describe('M5.7.1 Validation Audit Blind Mode & Reload Check (B3)', () => {
  let tmpDir: string;
  let container: AppContainer;
  let projectId: string;
  let frozenProtocolId: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m571-audit-'));
    container = await createContainer({
      dbPath: path.join(tmpDir, 'test.sqlite'),
      backupDir: path.join(tmpDir, 'backups'),
    });
    const projRes = createProject(container, {
      name: 'M5.7.1 Audit Project',
      description: 'Testing blind exclusion audit panel and reload',
    });
    if (!projRes.ok) throw new Error('Failed to create project');
    projectId = projRes.value.id;

    const seedRes = seedProtocolFromDocs(container, projectId);
    if (!seedRes.ok) throw new Error('Failed to seed protocol');
    const freezeRes = freezeProtocol(container, projectId, seedRes.value.id);
    if (!freezeRes.ok) throw new Error('Failed to freeze protocol');
    frozenProtocolId = freezeRes.value.id;
  });

  afterEach(() => {
    container.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('B3 check: refactored Validation panel hides model decision during blind sample and displays saved decisions after reload', async () => {
    const rec1 = createManualRecord(container, projectId, {
      title: 'A Systematic Review on Digital Twins',
      abstract:
        'This systematic review and survey synthesizes literature on digital twin architectures and applications across cyber-physical systems.',
      authors: 'Author X',
      year: '2024',
    });
    const rec2 = createManualRecord(container, projectId, {
      title: 'Literature Review of Industrial Cyber-Physical Systems',
      abstract:
        'This systematic literature review comprehensively surveys industrial cyber-physical systems and digital twin paradigms across manufacturing industries.',
      authors: 'Author Y',
      year: '2024',
    });
    expect(rec1.ok && rec2.ok).toBe(true);

    const run = await startStage1Run(container, projectId, {
      protocolVersionId: frozenProtocolId,
      runKind: 'PILOT',
      provider: 'MOCK',
      modelId: 'mock-stage1-v2',
      thinkingLevel: 'LOW',
      concurrency: 2,
      minDelayMs: 0,
      budgetCapUsd: 0,
      targetScope: 'ALL_UNSCREENED',
    });
    expect(run.ok).toBe(true);
    if (!run.ok) return;
    await executeStage1RunStep(container, projectId, run.value.id, 10);

    const draw = drawAuditSample(container, {
      projectId,
      sampleType: 'STAGE1_EXCLUSION_AUDIT',
      targetSize: 2,
      seed: 'b3-audit-reload-check',
    });
    expect(draw.ok).toBe(true);
    if (!draw.ok) return;
    const sampleId = draw.value.sample.id;

    // 1. Initial state: model decisions strictly hidden
    const initialWb = getValidationWorkbench(container, projectId, sampleId);
    expect(initialWb.ok).toBe(true);
    if (!initialWb.ok) return;
    expect(initialWb.value.exclusionAuditReport?.isComplete).toBe(false);
    for (const item of initialWb.value.selectedSampleItems) {
      expect(item.aiDecisionRevealed).toBeNull();
      expect(item.blindDecision).toBeNull();
    }

    // 2. Submit blind decision for first member
    const firstMember = draw.value.members[0]!;
    const saveRes = submitSampleBlindDecision(container, {
      projectId,
      sampleId,
      recordId: firstMember.recordId,
      decision: 'EXCLUDE',
      exclusionCodes: ['EC-1'],
      rationale: 'Secondary survey confirmed during audit',
    });
    expect(saveRes.ok).toBe(true);

    // 3. Reload workbench (simulates browser reload)
    const reloadedWb = getValidationWorkbench(container, projectId, sampleId);
    expect(reloadedWb.ok).toBe(true);
    if (!reloadedWb.ok) return;

    // AI decisions MUST remain hidden
    expect(reloadedWb.value.exclusionAuditReport?.isComplete).toBe(false);
    for (const item of reloadedWb.value.selectedSampleItems) {
      expect(item.aiDecisionRevealed).toBeNull();
    }

    // Saved decision for first item is restored on reload
    const reloadedFirstItem = reloadedWb.value.selectedSampleItems.find(
      (it) => it.recordId === firstMember.recordId
    );
    expect(reloadedFirstItem).toBeDefined();
    expect(reloadedFirstItem?.blindDecision).toBe('EXCLUDE');
    expect(reloadedFirstItem?.blindAllCodes).toEqual(['EC-1']);
    expect(reloadedFirstItem?.blindRationale).toBe('Secondary survey confirmed during audit');

    // Unsaved second item remains pending
    const secondMember = draw.value.members[1]!;
    const reloadedSecondItem = reloadedWb.value.selectedSampleItems.find(
      (it) => it.recordId === secondMember.recordId
    );
    expect(reloadedSecondItem).toBeDefined();
    expect(reloadedSecondItem?.blindDecision).toBeNull();

    // 4. Component verification: refactored UI panels render shielded state & saved decisions
    const initialReaderHtml = ReactDOMServer.renderToString(
      React.createElement(ValidationBlindReaderPane, {
        activeItem: initialWb.value.selectedSampleItems[0]!,
        activeIndex: 0,
        totalItems: 2,
        allowedCodes: ['EC-1', 'EC-2', 'EC-3'],
        isAuditComplete: false,
        decision: 'EXCLUDE',
        codes: ['EC-1'],
        rationale: '',
        busy: false,
        onPrev: () => {},
        onNext: () => {},
        onChangeDecision: () => {},
        onToggleCode: () => {},
        onChangeRationale: () => {},
        onSaveBlind: () => {},
      })
    );
    expect(initialReaderHtml).toContain('data-testid="blind-mode-shield"');
    expect(initialReaderHtml).toContain('AI decision hidden (blind audit mode)');
    expect(initialReaderHtml).not.toContain('Unblinded AI decision');

    const reloadedReaderHtml = ReactDOMServer.renderToString(
      React.createElement(ValidationBlindReaderPane, {
        activeItem: reloadedFirstItem!,
        activeIndex: 0,
        totalItems: 2,
        allowedCodes: ['EC-1', 'EC-2', 'EC-3'],
        isAuditComplete: false,
        decision: reloadedFirstItem!.blindDecision!,
        codes: [...reloadedFirstItem!.blindAllCodes],
        rationale: reloadedFirstItem!.blindRationale,
        busy: false,
        onPrev: () => {},
        onNext: () => {},
        onChangeDecision: () => {},
        onToggleCode: () => {},
        onChangeRationale: () => {},
        onSaveBlind: () => {},
      })
    );
    expect(reloadedReaderHtml).toContain('data-testid="blind-mode-shield"');
    expect(reloadedReaderHtml).toContain('AI decision shielded until entire audit sample is completed');
    expect(reloadedReaderHtml).not.toContain('Unblinded AI decision');

    const listHtml = ReactDOMServer.renderToString(
      React.createElement(ValidationSampleMembersList, {
        items: reloadedWb.value.selectedSampleItems,
        activeIndex: 0,
        onSelectIndex: () => {},
      })
    );
    expect(listHtml).toContain('Exclude');
    expect(listHtml).toContain('Pending');
  });
});
