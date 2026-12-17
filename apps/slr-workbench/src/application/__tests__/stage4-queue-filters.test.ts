import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { attachManualFullText } from '../use-cases/fulltext-use-cases';
import { createOrUpdateStage3_4PilotSample } from '../use-cases/pilot-sample-use-cases';
import { createSimpleTestPdf } from './fixtures/m4-pdf-fixtures';
import { handleGetCodingWorkbench } from '@/api/coding-handlers';
import {
  CODING_QUEUE_FILTER_OPTIONS,
  filterCodingQueueItems,
  type CodingQueueFilter,
} from '@/domain/coding/queue-filters';
import type {
  CodingDerivedVariables,
  CodingRecordEntity,
  CodingRecordStatus,
  CodingValidationFlag,
  Stage4Payload,
} from '@/domain/coding/types';
import type { CodingWorkbenchData } from '@/ui/screens/coding/types';

function makeCodingRecord(params: {
  id: string;
  projectId: string;
  recordId: string;
  protocolVersionId: string;
  coderType: 'AI' | 'HUMAN';
  status: CodingRecordStatus;
  createdAt: string;
  flags?: readonly CodingValidationFlag[];
  unverifiedQuotes?: readonly string[];
  payload?: Stage4Payload;
  derived?: Partial<CodingDerivedVariables>;
}): CodingRecordEntity {
  return {
    id: params.id,
    projectId: params.projectId,
    recordId: params.recordId,
    protocolVersionId: params.protocolVersionId,
    coderType: params.coderType,
    coderId: params.coderType === 'HUMAN' ? 'researcher' : 'mock-model',
    codebookVersion: '1.0.0',
    codebookSha256: 'sha',
    promptTemplateId: 'stage4_v1',
    promptHash: 'h',
    llmAuditLogId: null,
    payload: params.payload ?? { evidence: [], fields: {} },
    validation: {
      status: params.status,
      flags: params.flags ?? [],
      unverifiedQuotes: params.unverifiedQuotes ?? [],
    },
    derived: {
      status_LATENCY: 'N',
      status_MEMORY: 'N',
      status_ENERGY: 'N',
      status_THERMAL: 'N',
      status_NETWORK: 'N',
      status_COMPUTE_UTIL: 'N',
      status_SIZE_MASS: 'N',
      lowest_twin_tier: 'NR',
      agri_label: 'Other',
      hil_flag: false,
      ...params.derived,
    },
    status: params.status,
    supersededBy: null,
    createdAt: params.createdAt,
  };
}

async function seedIncludedPaper(container: AppContainer, projectId: string, title: string): Promise<string> {
  const res = createManualRecord(container, projectId, { title });
  if (!res.ok || !res.value.recordId) throw new Error(`Failed to create ${title}`);
  const recordId = res.value.recordId;
  await attachManualFullText(container, projectId, {
    recordId,
    fileName: `${recordId}.pdf`,
    rawContent: await createSimpleTestPdf(title, 'Fulltext body for Stage 4 queue test.'),
  });
  const nowIso = container.clock.nowIso();
  for (const stage of ['STAGE_1', 'STAGE_2', 'STAGE_3'] as const) {
    container.screening.insertHumanDecision(projectId, {
      id: `dec-${stage}-${recordId}`,
      projectId,
      recordId,
      stage,
      mode: 'STANDARD',
      sampleId: null,
      decision: 'INCLUDE',
      primaryCode: 'NONE',
      allCodes: [],
      qaScoresJson: null,
      qaTotal: null,
      qaBand: null,
      rationale: `${stage} include`,
      protocolVersionId: null,
      createdAt: nowIso,
    });
  }
  return recordId;
}

describe('Stage 4 coding queue counts and filters', () => {
  let container: AppContainer;

  beforeEach(async () => {
    container = await createContainer({ dbPath: ':memory:' });
  });

  afterEach(() => {
    container.close();
  });

  it('computes per-paper coded count <= total and matches badge count == listed rows for every filter across pilot + production + human versions', async () => {
    const projectRes = createProject(container, { name: 'Queue Filter Test' });
    if (!projectRes.ok) throw new Error('Project creation failed');
    const projectId = projectRes.value.id;

    const seedRes = seedProtocolFromDocs(container, projectId);
    if (!seedRes.ok) throw new Error('Protocol seed failed');
    const v1 = seedRes.value;
    freezeProtocol(container, projectId, v1.id);

    const v2Id = 'proto-active-v2';
    container.protocols.insert(projectId, {
      ...v1,
      id: v2Id,
      parentVersionId: v1.id,
      versionNumber: 2,
      semver: '1.1.0',
      status: 'FROZEN',
      createdAt: '2026-01-02T00:00:00Z',
      frozenAt: '2026-01-02T00:00:00Z',
    });

    const p1 = await seedIncludedPaper(container, projectId, 'Paper 1 - Pilot + Production + Human');
    const p2 = await seedIncludedPaper(container, projectId, 'Paper 2 - Valid AI with field needs_review');
    const p3 = await seedIncludedPaper(container, projectId, 'Paper 3 - Flagged AI with all diagnostics');
    const p4 = await seedIncludedPaper(container, projectId, 'Paper 4 - Invalid AI');
    const p5 = await seedIncludedPaper(container, projectId, 'Paper 5 - Uncoded');
    const p6 = await seedIncludedPaper(container, projectId, 'Paper 6 - Human Incomplete Draft');

    expect(createOrUpdateStage3_4PilotSample(container, projectId, { recordIds: [p1, p2] }).ok).toBe(true);

    // Paper 1: older pilot AI (v1) + newer production AI (v2) + saved human review (v2, still has warning flag)
    container.coding.insertCodingRecord(projectId, makeCodingRecord({
      id: 'c-p1-pilot-ai', projectId, recordId: p1, protocolVersionId: v1.id,
      coderType: 'AI', status: 'VALID_WITH_FLAGS', createdAt: '2026-01-01T10:00:00Z',
    }));
    container.coding.insertCodingRecord(projectId, makeCodingRecord({
      id: 'c-p1-prod-ai', projectId, recordId: p1, protocolVersionId: v2Id,
      coderType: 'AI', status: 'VALID_WITH_FLAGS', createdAt: '2026-01-03T10:00:00Z',
      flags: [{ fieldId: 'domain', rule: 'CONSISTENCY_VIOLATION', message: 'flag', severity: 'WARNING' }],
    }));
    container.coding.insertCodingRecord(projectId, makeCodingRecord({
      id: 'c-p1-human', projectId, recordId: p1, protocolVersionId: v2Id,
      coderType: 'HUMAN', status: 'VALID_WITH_FLAGS', createdAt: '2026-01-04T10:00:00Z',
      flags: [{ fieldId: 'domain', rule: 'CONSISTENCY_VIOLATION', message: 'flag', severity: 'WARNING' }],
    }));

    // Paper 2: AI VALID with field.needs_review=true but no flags or unverified quotes
    container.coding.insertCodingRecord(projectId, makeCodingRecord({
      id: 'c-p2-ai', projectId, recordId: p2, protocolVersionId: v2Id,
      coderType: 'AI', status: 'VALID', createdAt: '2026-01-03T11:00:00Z',
      payload: { evidence: [], fields: { domain: { codes: ['AGR_ARABLE'], evidence_ids: [], needs_review: true } } },
    }));

    // Paper 3: AI VALID_WITH_FLAGS with OTHER, unverified quote, consistency, target_not_edge, no_r_ec6
    container.coding.insertCodingRecord(projectId, makeCodingRecord({
      id: 'c-p3-ai', projectId, recordId: p3, protocolVersionId: v2Id,
      coderType: 'AI', status: 'VALID_WITH_FLAGS', createdAt: '2026-01-03T12:00:00Z',
      flags: [
        { fieldId: 'domain', rule: 'CONSISTENCY_VIOLATION', message: 'mismatch', severity: 'WARNING' },
        { fieldId: 'runtime_measurements', rule: 'TARGET_NOT_EDGE_TWIN_HOST', message: 'not edge', severity: 'WARNING' },
        { rule: 'NO_R_DESPITE_EC6', message: 'no R', severity: 'WARNING' },
      ],
      unverifiedQuotes: ['E1'],
      payload: {
        evidence: [{ id: 'E1', quote: 'missing', location: 'p.1', quote_verified: 'UNVERIFIED' }],
        fields: { domain: { codes: ['OTHER'], evidence_ids: ['E1'] } },
      },
      derived: { TARGET_NOT_EDGE_TWIN_HOST: true, NO_R_DESPITE_EC6: true },
    }));

    // Paper 4: AI INVALID; Paper 6: Human INCOMPLETE draft
    container.coding.insertCodingRecord(projectId, makeCodingRecord({
      id: 'c-p4-ai', projectId, recordId: p4, protocolVersionId: v2Id,
      coderType: 'AI', status: 'INVALID', createdAt: '2026-01-03T13:00:00Z',
      flags: [{ fieldId: 'domain', rule: 'FIELD_MISSING', message: 'missing', severity: 'ERROR' }],
    }));
    container.coding.insertCodingRecord(projectId, makeCodingRecord({
      id: 'c-p6-human-draft', projectId, recordId: p6, protocolVersionId: v2Id,
      coderType: 'HUMAN', status: 'INCOMPLETE', createdAt: '2026-01-03T14:00:00Z',
    }));

    const res = await handleGetCodingWorkbench(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/coding`),
      container
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as CodingWorkbenchData;

    expect(body.stats.totalRecords).toBe(6);
    expect(body.stats.codedCount).toBe(3); // p1 (HUMAN), p2 (AI VALID), p3 (AI VALID_WITH_FLAGS)
    expect(body.stats.codedCount).toBeLessThanOrEqual(body.stats.totalRecords);

    const idsFor = (filter: CodingQueueFilter) =>
      filterCodingQueueItems(body.items, filter, body.pilotRecordIds ?? []).map((i) => i.record.id);

    expect(idsFor('ALL')).toEqual([p1, p2, p3, p4, p5, p6]);
    expect(idsFor('PILOT_SAMPLE')).toEqual([p1, p2]);
    expect(idsFor('CODED')).toEqual([p1, p2, p3]);
    expect(idsFor('UNCODED')).toEqual([p4, p5, p6]);
    expect(idsFor('FLAGGED')).toEqual([p3]); // p1 left Flagged after human verification
    expect(idsFor('NEEDS_REVIEW')).toEqual([p3, p4, p6]); // p1 human-verified & p2 Valid without flags excluded
    expect(idsFor('OTHER')).toEqual([p3]);
    expect(idsFor('UNVERIFIED_QUOTES')).toEqual([p3]);
    expect(idsFor('CONSISTENCY_FLAGS')).toEqual([p1, p3]);
    expect(idsFor('TARGET_NOT_EDGE')).toEqual([p3]);
    expect(idsFor('NO_R_EC6')).toEqual([p3]);
    expect(idsFor('ERROR')).toEqual([p4]);
    expect(body.items.find((i) => i.record.id === p6)?.studyStatus).toBe('IN_REVIEW');

    for (const opt of CODING_QUEUE_FILTER_OPTIONS) {
      const listed = filterCodingQueueItems(body.items, opt.value, body.pilotRecordIds ?? []);
      expect(body.filterCounts?.[opt.value]).toBe(listed.length);
    }
  });

  it('returns 0 for Pilot sample when no pilot sample exists (no slice(0, 10) fallback)', async () => {
    const projectRes = createProject(container, { name: 'Empty Pilot Test' });
    if (!projectRes.ok) throw new Error('Project creation failed');
    const projectId = projectRes.value.id;
    await seedIncludedPaper(container, projectId, 'Solo Paper');

    const res = await handleGetCodingWorkbench(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/coding`),
      container
    );
    const body = (await res.json()) as CodingWorkbenchData;
    expect(body.pilotRecordIds).toEqual([]);
    expect(body.filterCounts?.PILOT_SAMPLE).toBe(0);
    expect(filterCodingQueueItems(body.items, 'PILOT_SAMPLE', body.pilotRecordIds ?? [])).toEqual([]);
  });
});
