import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { evaluateCodingPayload } from '@/domain/coding/evaluate';
import {
  checkStage4PayloadStructure,
  parseStage4PayloadText,
  summarizeStage4Import,
} from '@/domain/coding/parse-stage4-text';
import type { CodebookDef } from '@/domain/coding/validate';
import { sha256Hex } from '@/domain/shared/sha256';
import { reviewCodingRecord } from '../use-cases/coding-review-use-cases';
import { attachManualFullText } from '../use-cases/fulltext-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { validateAndBuildStageResult } from '../use-cases/run-stage-validator';
import { createSimpleTestPdf } from './fixtures/m4-pdf-fixtures';

describe('M5.35 Stage 4 JSON Import & Provenance', () => {
  let tempDir: string;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m535-import-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
  });

  afterEach(() => {
    container.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('parses and evaluates the PV inverter fixture against codebook 2.3.0 identically to the AI path and logs CODING_DRAFT_IMPORTED_FROM_JSON on save', async () => {
    const rawJson = fs.readFileSync(
      path.resolve(__dirname, './fixtures/stage4-import-pv-inverter.json'),
      'utf8'
    );
    const codebook230 = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, '../../../docs/codebook_v2_draft.json'), 'utf8')
    ) as CodebookDef;

    const parsed = parseStage4PayloadText(rawJson);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const structErrors = checkStage4PayloadStructure(parsed.value);
    expect(structErrors).toEqual([]);

    const summary = summarizeStage4Import(parsed.value, codebook230);
    expect(summary.recognizedFieldCount).toBe(18);
    expect(summary.totalCodebookFields).toBe(18);
    expect(summary.unknownFieldIds).toEqual([]);
    expect(summary.missingFieldIds).toEqual([]);
    expect(summary.evidenceCount).toBe(16);
    expect(summary.itemCountsByField).toEqual({
      hardware_units: 2,
      runtime_measurements: 4,
      resource_budget: 2,
      physical_footprint: 0,
      models: 10,
      protocols: 0,
    });

    const proj = createProject(container, { name: 'M5.35 PV Inverter', description: '' });
    if (!proj.ok) throw new Error('proj fail');
    const seed = seedProtocolFromDocs(container, proj.value.id);
    if (!seed.ok) throw new Error('seed fail');
    container.protocols.updateDraft(proj.value.id, { ...seed.value, codebook: codebook230 as never });
    const frozen = freezeProtocol(container, proj.value.id, seed.value.id);
    if (!frozen.ok) throw new Error('freeze fail');

    const rec = createManualRecord(container, proj.value.id, {
      title: 'State-Space Based Digital Twin of Single-Stage PV Inverter',
      authors: 'Pandey, R.; Kumar, N.',
      year: '2026',
    });
    if (!rec.ok || !rec.value.recordId) throw new Error('rec fail');
    const recordId = rec.value.recordId;

    const fullTextQuote = parsed.value.evidence.map((e) => e.quote).join(' ');
    const asciiPdfText = fullTextQuote.replace(/[^\x20-\x7E]/g, ' ');
    await attachManualFullText(container, proj.value.id, {
      recordId,
      fileName: 'pv-inverter.pdf',
      rawContent: await createSimpleTestPdf('State-Space PV Inverter', asciiPdfText),
    });

    const evalUi = evaluateCodingPayload({
      payload: parsed.value,
      codebook: codebook230,
      fullText: fullTextQuote,
      verifyQuotes: true,
      allowIncomplete: true,
    });
    expect(evalUi.validation.status).not.toBe('INVALID');
    expect(evalUi.validation.status).not.toBe('INCOMPLETE');
    expect(evalUi.derived.status_LATENCY).toBe('R');

    const aiRes = validateAndBuildStageResult({
      deps: container,
      id: 'sr-ai-pv',
      projectId: proj.value.id,
      runId: 'run-pv',
      llmCallId: 'call-pv',
      record: container.identification.findRecordById(proj.value.id, recordId)!,
      protocol: frozen.value,
      stage: 'STAGE_4',
      rawResponseText: rawJson,
      createdAt: '2026-11-20T12:00:00Z',
    });
    expect(aiRes.ok).toBe(true);
    if (!aiRes.ok) return;

    const jsonHash = sha256Hex(rawJson.trim());
    const humanSaved = reviewCodingRecord(container, {
      projectId: proj.value.id,
      recordId,
      reviewerId: 'researcher',
      protocolVersionId: frozen.value.id,
      payload: parsed.value,
      importedFromJson: { sha256: jsonHash },
    });

    expect(humanSaved.status).not.toBe('INVALID');
    expect(humanSaved.derived).toEqual(aiRes.value.derived);

    const events = container.auditEvents.listByProject(proj.value.id);
    const importEvent = events.find((e) => e.eventType === 'CODING_DRAFT_IMPORTED_FROM_JSON');
    expect(importEvent).toBeDefined();
    expect(importEvent?.entityId).toBe(humanSaved.id);
    expect(JSON.parse(importEvent!.payloadJson)).toMatchObject({
      recordId,
      sha256: jsonHash,
      status: humanSaved.status,
    });
  });
});
