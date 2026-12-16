import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { createOrUpdateStage3_4PilotSample } from '../use-cases/pilot-sample-use-cases';
import { computeStage34PilotProgress } from '../use-cases/stage34-pilot-progress-helper';
import {
  applyHumanCodingExactMappings,
  previewHumanCodingMigration,
} from '../use-cases/coding-human-migration-use-cases';
import { reviewCodingRecord } from '../use-cases/coding-review-use-cases';
import { CodingAgreementUseCases } from '../use-cases/coding-agreement-use-cases';
import { drawIndependentCoreSample, loadIndependentCoreCheckState } from '../use-cases/independent-core-use-cases';
import type { Stage4Payload } from '@/domain/coding/types';

describe('M5.34 Human Coding Migration & INCOMPLETE Status', () => {
  let tempDir: string;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m534-mig-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
  });

  afterEach(() => {
    container.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('previews without DB writes, applies exact mappings via superseding row + audit event, and excludes INCOMPLETE from pilot & agreement', () => {
    const proj = createProject(container, { name: 'Mig', description: 'Mig' });
    if (!proj.ok) throw new Error('proj fail');
    const seed = seedProtocolFromDocs(container, proj.value.id);
    if (!seed.ok) throw new Error('seed fail');
    const codebook230 = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, '../../../docs/codebook_v2_draft.json'), 'utf8')
    );
    container.protocols.updateDraft(proj.value.id, { ...seed.value, codebook: codebook230 });
    const frozen = freezeProtocol(container, proj.value.id, seed.value.id);
    if (!frozen.ok) throw new Error('freeze fail');

    const rec = createManualRecord(container, proj.value.id, { title: 'Paper 1', authors: 'A', year: '2026' });
    if (!rec.ok || !rec.value.recordId) throw new Error('rec fail');
    const recordId = rec.value.recordId;

    container.screening.insertHumanDecision(proj.value.id, {
      id: 'hd-s2',
      projectId: proj.value.id,
      recordId,
      stage: 'STAGE_2',
      mode: 'STANDARD',
      sampleId: null,
      decision: 'INCLUDE',
      primaryCode: 'NONE',
      allCodes: [],
      qaScoresJson: null,
      qaTotal: null,
      qaBand: null,
      rationale: 'inc',
      createdAt: container.clock.nowIso(),
    });
    const pilot = createOrUpdateStage3_4PilotSample(container, proj.value.id, { recordIds: [recordId] });
    if (!pilot.ok) throw new Error('pilot fail');

    const incompletePayload: Stage4Payload = {
      evidence: [],
      fields: {
        twin_label: { codes: ['DT_SELF'], evidence_ids: [] },
        hardware_units: { status: 'CODED', items: [{ unit_id: 'H1', model_verbatim: 'STM32', tier: '', role: '', evidence_ids: [] }] },
      },
    };
    const savedIncomplete = reviewCodingRecord(container, {
      projectId: proj.value.id,
      recordId,
      payload: incompletePayload,
      reviewerId: 'researcher',
      protocolVersionId: frozen.value.id,
    });
    expect(savedIncomplete.status).toBe('INCOMPLETE');

    // Incomplete human coding does NOT count as coded in pilot progress
    const progress = computeStage34PilotProgress(container, proj.value.id, pilot.value);
    expect(progress?.stage4.humanScoredCount).toBe(0);

    // Insert AI record and verify agreement excludes INCOMPLETE pair with visible reason
    container.coding.insertCodingRecord(proj.value.id, {
      ...savedIncomplete,
      id: 'ai-rec-1',
      coderType: 'AI',
      coderId: 'mock',
      status: 'VALID',
    });
    const agreementCsv = new CodingAgreementUseCases(container).computeCodingAgreement(proj.value.id);
    expect(agreementCsv).toContain('excluded_incomplete_count,excluded_incomplete_reason');
    expect(agreementCsv).toContain('human coding is INCOMPLETE');

    // Now test legacy migration with unmapped DIAGNOSIS_RUL
    const legacyPayload: Stage4Payload = {
      evidence: [],
      fields: {
        twin_label: { codes: ['DT_SELF'], evidence_ids: [] },
        runtime_measurements: {
          status: 'CODED',
          items: [{ dimension: 'LATENCY', metric: 'LAT_STEP', value: '10', unit: 'ms', measured_on: 'TARGET', phase: 'RUNTIME', location: 'Sec 4', evidence_ids: [] }],
        },
        models: {
          status: 'CODED',
          items: [{ model_verbatim: 'EKF', function: 'DIAGNOSIS_RUL', evidence_ids: [] }],
        },
      },
    };
    const saved = reviewCodingRecord(container, {
      projectId: proj.value.id,
      recordId,
      payload: legacyPayload,
      reviewerId: 'researcher',
      protocolVersionId: frozen.value.id,
    });

    // Preview makes zero DB writes
    const countBefore = container.coding.listAll(proj.value.id).length;
    const preview = previewHumanCodingMigration(container, proj.value.id);
    expect(container.coding.listAll(proj.value.id).length).toBe(countBefore);
    expect(preview.papersNeedingAction).toBe(1);

    // Explicit apply creates superseding row + audit event, leaves DIAGNOSIS_RUL untouched
    const applied = applyHumanCodingExactMappings(container, proj.value.id, [recordId]);
    expect(applied.updatedCount).toBe(1);
    const currentHuman = container.coding.getCurrentByRecordId(proj.value.id, recordId, 'HUMAN')!;
    expect(currentHuman.id).not.toBe(saved.id);
    expect((currentHuman.payload.fields.models as { items: Array<Record<string, unknown>> }).items[0]!.function).toBe('DIAGNOSIS_RUL');
    const audits = container.auditEvents.listByProject(proj.value.id);
    expect(audits.some((a) => a.eventType === 'HUMAN_CODING_EXACT_MIGRATION_APPLIED')).toBe(true);
  });

  it('ignores fresh 2.3.0 independent core blind codings (non-core fields omitted) while preserving agreement detection', () => {
    const proj = createProject(container, { name: 'Core Blind Mig', description: 'Test' });
    if (!proj.ok) throw new Error('proj fail');
    const seed = seedProtocolFromDocs(container, proj.value.id);
    if (!seed.ok) throw new Error('seed fail');
    const codebook230 = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, '../../../docs/codebook_v2_draft.json'), 'utf8')
    );
    container.protocols.updateDraft(proj.value.id, { ...seed.value, codebook: codebook230 });
    const frozen = freezeProtocol(container, proj.value.id, seed.value.id);
    if (!frozen.ok) throw new Error('freeze fail');

    const rec = createManualRecord(container, proj.value.id, { title: 'Independent Core Paper', authors: 'A', year: '2026' });
    if (!rec.ok || !rec.value.recordId) throw new Error('rec fail');
    const recordId = rec.value.recordId;
    const nowIso = container.clock.nowIso();
    for (const stage of ['STAGE_1', 'STAGE_2', 'STAGE_3'] as const) {
      container.screening.insertHumanDecision(proj.value.id, {
        id: `hd-${stage}`, projectId: proj.value.id, recordId, stage, mode: 'STANDARD',
        sampleId: null, decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [],
        qaScoresJson: null, qaTotal: null, qaBand: null, rationale: 'inc', createdAt: nowIso,
      });
    }

    const corePayload: Stage4Payload = {
      evidence: [],
      fields: {
        topology: { codes: ['EDGE_ONLY'], evidence_ids: [] },
        test_setting: { codes: ['LAB'], evidence_ids: [] },
        physical_twin_type: { codes: ['REAL'], evidence_ids: [] },
        hardware_units: { status: 'CODED', items: [{ unit_id: 'H1', model_verbatim: 'MAX 10', tier: 'FPGA_SOC', role: 'TWIN_HOST', evidence_ids: [] }] },
        runtime_measurements: {
          status: 'CODED',
          items: [{ dimension: 'LATENCY', metric_type: 'LAT_STEP', metric_verbatim: 'step', value: '50', unit: 'ns', measured_on: 'TARGET', phase: 'RUNTIME', scope: 'MODEL', device_ref: 'H1', location: 'Sec 2', evidence_ids: [] }],
        },
      },
    };
    const savedBlind = reviewCodingRecord(container, {
      projectId: proj.value.id,
      recordId,
      payload: corePayload,
      reviewerId: 'researcher',
      protocolVersionId: frozen.value.id,
      codingRole: 'BLIND_CORE_CHECK',
    });
    expect(savedBlind.status).toBe('INCOMPLETE');
    expect(savedBlind.codebookVersion).toBe('2.3.0');

    // Insert AI coding so paper is in Stage 4 pool & paired for independent core agreement
    container.coding.insertCodingRecord(proj.value.id, {
      ...savedBlind,
      id: 'ai-core-1',
      coderType: 'AI',
      coderId: 'mock',
      codingRole: 'FULL_REVIEW',
      status: 'VALID',
    });
    const drawn = drawIndependentCoreSample(container, { projectId: proj.value.id, seed: 's1', targetSize: 1 });
    expect(drawn.ok).toBe(true);

    const migPreview = previewHumanCodingMigration(container, proj.value.id);
    expect(migPreview.papersNeedingAction).toBe(0);
    expect(migPreview.papers[0]?.needsAction).toBe(false);
    expect(migPreview.papers[0]?.unmappedItems).toEqual([]);

    const applied = applyHumanCodingExactMappings(container, proj.value.id);
    expect(applied.updatedCount).toBe(0);
    expect(container.coding.getCurrentByRecordId(proj.value.id, recordId, 'HUMAN', 'BLIND_CORE_CHECK')?.id).toBe(savedBlind.id);

    const coreState = loadIndependentCoreCheckState(container, proj.value.id);
    expect(coreState.members[0]?.hasBlindHumanCoding).toBe(true);
    expect(coreState.report?.pairedPapers).toBe(1);
    expect(coreState.report?.metrics.find((m) => m.metricId === 'status_LATENCY')?.agreedCount).toBe(1);
  });
});
