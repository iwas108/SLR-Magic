import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CodingAgreementUseCases } from '../use-cases/coding-agreement-use-cases';
import { deriveCodingVariables } from '@/domain/coding/derive';
import type { CodingRecordEntity, Stage4Payload } from '@/domain/coding/types';
import type { CodebookDef } from '@/domain/coding/validate';
import type { CodingRepositoryPort, ProtocolRepositoryPort } from '../ports';

const codebookV1 = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../../../docs/codebook_v1.json'), 'utf8')
) as CodebookDef;
const codebook230 = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../../../docs/codebook_v2_draft.json'), 'utf8')
) as CodebookDef;

describe('M5.34 Agreement Export 2.3.0 Symmetry & Active Protocol Selection', () => {
  it('selects latest frozen protocol (v1.4.1 / 2.3.0) over older v1.0.0 and compares all 2.3.0 fields symmetrically', () => {
    const mkPayload = (unitVariant: { val: string; unit: string }, evIds: string[]): Stage4Payload => ({
      evidence: [{ id: 'E1', quote: 'q', location: 'Sec 1' }, { id: 'E2', quote: 'q2', location: 'Sec 2' }],
      fields: {
        twin_label: { codes: ['DT_SELF'], evidence_ids: evIds },
        domain: { codes: ['MANUF', 'AGRI_CEA'], evidence_ids: evIds },
        hardware_units: {
          status: 'CODED',
          items: [{ unit_id: 'H1', model_verbatim: 'STM32', tier: 'MCU', role: 'TWIN_HOST', evidence_ids: evIds }],
        },
        topology: { codes: ['EDGE_ONLY'], evidence_ids: evIds },
        runtime_measurements: {
          status: 'CODED',
          items: [{ dimension: 'LATENCY', metric_type: 'LAT_STEP', metric_verbatim: 'step', value: '10', unit: 'ms', statistic: 'MEAN', scope: 'DEVICE', measured_on: 'TARGET', phase: 'RUNTIME', device_ref: 'H1', deployed: true, location: 'Sec 2', evidence_ids: evIds }],
        },
        resource_budget: { status: 'CODED', items: [{ resource: 'SRAM', limit_value: '256', unit: 'kB', evidence_ids: evIds }] },
        power_source: { codes: ['MAINS'], evidence_ids: evIds },
        test_setting: { codes: ['LAB'], evidence_ids: evIds },
        trial_duration: { status: 'CODED', value: unitVariant.val, unit: unitVariant.unit, single_run: true, location: 'Sec 3', evidence_ids: evIds },
        physical_twin_type: { codes: ['REAL'], evidence_ids: evIds },
        physical_footprint: { status: 'CODED', items: [{ kind: 'SIZE', value: '10', unit: 'cm', device_ref: 'H1', location: 'Sec 2', evidence_ids: evIds }] },
        models: {
          status: 'CODED',
          items: [{ name_verbatim: 'EKF', family: 'ESTIMATOR', function: 'STATE_ESTIMATION', role: 'DEPLOYED', host: 'EDGE', device_ref: 'H1', model_update: 'STATIC', accuracy_reporting: 'ON_TARGET', accuracy_metric_verbatim: 'RMSE 0.1', asset_nature: 'PHYSICAL', evidence_ids: evIds }],
        },
        optimisation: { codes: ['QUANT'], evidence_ids: evIds },
        actuation: { codes: ['ADVISORY'], evidence_ids: evIds },
        control_paradigm: { codes: ['NA'], evidence_ids: [] },
        protocols: { status: 'CODED', items: [{ name_verbatim: 'MQTT', layer: 'APPLICATION', evidence_ids: evIds }] },
        data_model: { codes: ['TEXT_SCHEMA'], evidence_ids: evIds },
        barriers: { codes: ['NR'], evidence_ids: [] },
      },
    });

    const pAi = mkPayload({ val: '120', unit: 'min' }, ['E1', 'E2']);
    const pHu = mkPayload({ val: '2', unit: 'h' }, ['E2']);
    const recAi: CodingRecordEntity = {
      id: 'ai-1', projectId: 'p1', recordId: 'r1', protocolVersionId: 'pv-141',
      coderType: 'AI', coderId: 'argon', codebookVersion: '2.3.0', codebookSha256: 's',
      promptTemplateId: 't', promptHash: 'h', llmAuditLogId: null,
      payload: pAi, validation: { status: 'VALID', flags: [], unverifiedQuotes: [] },
      derived: deriveCodingVariables(pAi, codebook230), status: 'VALID', supersededBy: null, createdAt: '2026-11-19T00:00:00Z',
    };
    const recHu: CodingRecordEntity = {
      ...recAi, id: 'hu-1', coderType: 'HUMAN', coderId: 'researcher',
      payload: pHu, derived: deriveCodingVariables(pHu, codebook230), createdAt: '2026-11-19T00:01:00Z',
    };

    const protocolsRepo = {
      listByProject: () => [
        { id: 'pv-100', semver: '1.0.0', versionNumber: 1, status: 'FROZEN', codebook: codebookV1 },
        { id: 'pv-141', semver: '1.4.1', versionNumber: 2, status: 'FROZEN', codebook: codebook230 },
      ],
    } as unknown as ProtocolRepositoryPort;
    const codingRepo = { listAll: () => [recAi, recHu] } as unknown as CodingRepositoryPort;

    const csv = new CodingAgreementUseCases({ protocols: protocolsRepo, coding: codingRepo }).computeCodingAgreement('p1');
    expect(csv).toContain('"physical_footprint"');
    expect(csv).toContain('"trial_duration","measurement",1,100.0');
    expect(csv).toContain('"status_LATENCY"');
    expect(csv).toContain('"status_COMPUTE_UTIL"');
    expect(csv).toContain('"lowest_edge_twin_tier"');
    expect(csv).toContain('"core_triad_R"');
    expect(csv).toContain('"edge_model_families"');
    expect(csv).toContain('"partial_emulation_flag"');
    expect(csv).not.toContain('"enclosure"');
  });
});
