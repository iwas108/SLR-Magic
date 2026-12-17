import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { createProject } from '../use-cases/project-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { attachManualFullText } from '../use-cases/fulltext-use-cases';
import { reviewCodingRecord } from '../use-cases/coding-review-use-cases';
import { validateAndBuildStageResult } from '../use-cases/run-stage-validator';
import type { Stage4Payload } from '@/domain/coding/types';
import { createSimpleTestPdf } from './fixtures/m4-pdf-fixtures';

describe('M5.34 Human vs AI Derivation & Validation Identity', () => {
  let tempDir: string;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m534-parity-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
  });

  afterEach(() => {
    container.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('produces identical derived R/M/N, derived variables, and validation flags for human and AI on identical 2.3.0 payload', async () => {
    const proj = createProject(container, { name: 'Parity', description: 'Parity' });
    if (!proj.ok) throw new Error('proj fail');
    const seed = seedProtocolFromDocs(container, proj.value.id);
    if (!seed.ok) throw new Error('seed fail');
    const codebook230 = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, '../../../docs/codebook_v2_draft.json'), 'utf8')
    );
    const updatedProto = { ...seed.value, codebook: codebook230, status: 'DRAFT' as const };
    container.protocols.updateDraft(proj.value.id, { ...seed.value, codebook: codebook230 });
    const frozen = freezeProtocol(container, proj.value.id, updatedProto.id);
    if (!frozen.ok) throw new Error('freeze fail');

    const rec = createManualRecord(container, proj.value.id, { title: 'Test Study', authors: 'A', year: '2026' });
    if (!rec.ok || !rec.value.recordId) throw new Error('rec fail');
    const recordId = rec.value.recordId;
    await attachManualFullText(container, proj.value.id, {
      recordId,
      fileName: 'study.pdf',
      rawContent: await createSimpleTestPdf('Test Study', 'Twin runs on STM32H743ZI with 120 us latency.'),
    });
    const canonical = container.identification.findRecordById(proj.value.id, recordId)!;

    const payload: Stage4Payload = {
      evidence: [{ id: 'E1', quote: 'Twin runs on STM32H743ZI with 120 us latency.', location: 'Page 1' }],
      fields: {
        twin_label: { codes: ['DT_SELF'], evidence_ids: ['E1'] },
        domain: { codes: ['MANUF'], evidence_ids: ['E1'] },
        hardware_units: {
          status: 'CODED',
          items: [{ unit_id: 'H1', model_verbatim: 'STM32H743ZI', spec_verbatim: '', cost_verbatim: '', tier: 'MCU', role: 'TWIN_HOST', evidence_ids: ['E1'] }],
        },
        topology: { codes: ['EDGE_ONLY'], evidence_ids: ['E1'] },
        runtime_measurements: {
          status: 'CODED',
          items: [{ dimension: 'LATENCY', metric_type: 'LAT_STEP', metric_verbatim: 'latency', value: '120', unit: 'us', statistic: 'NOT_STATED', scope: 'DEVICE', measured_on: 'TARGET', phase: 'RUNTIME', device_ref: 'H1', configuration: '', deployed: true, location: 'Page 1', evidence_ids: ['E1'] }],
        },
        resource_budget: { status: 'NR', items: [] },
        power_source: { codes: ['NR'], evidence_ids: [] },
        test_setting: { codes: ['LAB'], evidence_ids: ['E1'] },
        trial_duration: { status: 'NR', items: [] },
        physical_twin_type: { codes: ['REAL'], evidence_ids: ['E1'] },
        physical_footprint: { status: 'NR', items: [] },
        models: {
          status: 'CODED',
          items: [{ name_verbatim: 'EKF', family: 'ESTIMATOR', function: 'STATE_ESTIMATION', role: 'DEPLOYED', host: 'EDGE', device_ref: 'H1', model_update: 'STATIC', accuracy_reporting: 'ON_TARGET', accuracy_metric_verbatim: 'RMSE 0.1', asset_nature: 'PHYSICAL', evidence_ids: ['E1'] }],
        },
        optimisation: { codes: ['NONE'], evidence_ids: ['E1'] },
        actuation: { codes: ['ADVISORY'], evidence_ids: ['E1'] },
        control_paradigm: { codes: ['NA'], evidence_ids: [] },
        protocols: { status: 'NR', items: [] },
        data_model: { codes: ['NR'], evidence_ids: [] },
        barriers: { codes: ['NR'], evidence_ids: [] },
      },
    };

    const aiRes = validateAndBuildStageResult({
      deps: container,
      id: 'sr-ai-1',
      projectId: proj.value.id,
      runId: 'run-1',
      llmCallId: 'call-1',
      stage: 'STAGE_4',
      protocol: frozen.value,
      record: canonical,
      rawResponseText: JSON.stringify(payload),
      createdAt: container.clock.nowIso(),
    });
    expect(aiRes.ok).toBe(true);
    if (!aiRes.ok) return;

    const humanRes = reviewCodingRecord(container, {
      projectId: proj.value.id,
      recordId,
      payload,
      reviewerId: 'researcher',
      protocolVersionId: frozen.value.id,
    });

    expect(humanRes.derived).toEqual(aiRes.value.derived);
    expect(humanRes.validation).toEqual((aiRes.value as unknown as { validation: unknown }).validation);
    expect(humanRes.status).toBe('VALID');
  });
});
