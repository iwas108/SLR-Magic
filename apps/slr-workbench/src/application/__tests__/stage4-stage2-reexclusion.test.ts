import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handleGetCodingWorkbench } from '@/api/coding-handlers';
import { exportCodingLongCsv, exportCodingWideCsv } from '../use-cases/coding-amendment-use-cases';
import { attachManualFullText } from '../use-cases/fulltext-use-cases';
import { loadIndependentCoreCheckState } from '../use-cases/independent-core-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { filterCodingQueueItems } from '@/domain/coding/queue-filters';
import type { CodingRecordEntity } from '@/domain/coding/types';
import { createContainer, type AppContainer } from '@/infra/container';
import type { CodingWorkbenchData } from '@/ui/screens/coding/types';
import { createSimpleTestPdf } from './fixtures/m4-pdf-fixtures';

function makeFlaggedEc6Coding(projectId: string, recordId: string, protocolVersionId: string, id: string): CodingRecordEntity {
  return {
    id, projectId, recordId, protocolVersionId, coderType: 'AI', coderId: 'mock-model',
    codebookVersion: '2.3.0', codebookSha256: 'sha', promptTemplateId: 'stage4_v1', promptHash: 'h',
    llmAuditLogId: null,
    payload: { evidence: [], fields: { twin_label: { codes: ['DT_SELF'], evidence_ids: [] } } },
    validation: {
      status: 'VALID_WITH_FLAGS',
      flags: [{ rule: 'NO_R_DESPITE_EC6', message: 'No R runtime metric despite Stage 2 EC-6 pass', severity: 'WARNING' }],
      unverifiedQuotes: [],
    },
    derived: {
      status_LATENCY: 'N', status_MEMORY: 'N', status_ENERGY: 'N', status_THERMAL: 'N',
      status_NETWORK: 'N', status_COMPUTE_UTIL: 'N', status_SIZE_MASS: 'N',
      lowest_twin_tier: 'NR', agri_label: 'Other', hil_flag: false, NO_R_DESPITE_EC6: true,
    },
    status: 'VALID_WITH_FLAGS', supersededBy: null, createdAt: '2026-01-03T00:00:00Z',
  };
}

async function seedIncludedRecord(container: AppContainer, projectId: string, title: string): Promise<string> {
  const recRes = createManualRecord(container, projectId, { title });
  if (!recRes.ok || !recRes.value.recordId) throw new Error(`Failed to create record ${title}`);
  const recordId = recRes.value.recordId;
  await attachManualFullText(container, projectId, {
    recordId,
    fileName: `${recordId}.pdf`,
    rawContent: await createSimpleTestPdf(title, 'Edge digital twin full text.'),
  });
  for (const [idx, stage] of (['STAGE_1', 'STAGE_2'] as const).entries()) {
    container.screening.insertHumanDecision(projectId, {
      id: `hd-${stage}-${recordId}`, projectId, recordId, stage, mode: 'STANDARD', sampleId: null,
      decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [], qaScoresJson: null, qaTotal: null, qaBand: null,
      rationale: `${stage} include`, protocolVersionId: null, createdAt: `2026-01-0${idx + 1}T00:00:00Z`,
    });
  }
  return recordId;
}

describe('Stage 4 re-exclusion when manually excluded later in Stage 2', () => {
  let container: AppContainer;

  beforeEach(async () => {
    container = await createContainer({ dbPath: ':memory:' });
  });

  afterEach(() => {
    container.close();
  });

  it('removes Stage-2-excluded papers from Stage 4 Coding, No R Despite EC-6, exports, RMN synthesis, PRISMA, and independent core pool while preserving history', async () => {
    const proj = createProject(container, { name: 'Re-exclusion Test' });
    if (!proj.ok) throw new Error('Project creation failed');
    const projectId = proj.value.id;

    const seeded = seedProtocolFromDocs(container, projectId);
    if (!seeded.ok) throw new Error('Protocol seed failed');
    const proto = seeded.value;
    freezeProtocol(container, projectId, proto.id);

    const pKeep = await seedIncludedRecord(container, projectId, 'Paper Keep');
    const pReExcluded = await seedIncludedRecord(container, projectId, 'Paper Excluded Later in Stage 2');

    container.coding.insertCodingRecord(projectId, makeFlaggedEc6Coding(projectId, pKeep, proto.id, 'c-keep'));
    container.coding.insertCodingRecord(projectId, makeFlaggedEc6Coding(projectId, pReExcluded, proto.id, 'c-excl'));

    const beforeWb = (await (await handleGetCodingWorkbench(
      projectId, new Request(`http://127.0.0.1/api/projects/${projectId}/coding`), container
    )).json()) as CodingWorkbenchData;
    expect(beforeWb.stats.totalRecords).toBe(2);
    expect(beforeWb.stats.codedCount).toBe(2);
    expect(beforeWb.filterCounts?.NO_R_EC6).toBe(2);
    expect(filterCodingQueueItems(beforeWb.items, 'NO_R_EC6', []).map((i) => i.record.id).sort()).toEqual([pKeep, pReExcluded].sort());
    expect(exportCodingWideCsv(container, projectId)).toContain(pReExcluded);
    expect(container.reporting.getRmnSynthesisData(projectId)).toHaveLength(2);
    const beforePrisma = container.reporting.getPrismaFlowData(projectId, proto.id);
    expect(beforePrisma.codedRecordIds?.size).toBe(2);
    expect(beforePrisma.rmnLatencyCounts).toEqual({ R: 0, M: 0, N: 2 });
    expect(loadIndependentCoreCheckState(container, projectId).eligibleCandidates).toHaveLength(2);

    // Manually exclude pReExcluded in Stage 2 (strictly newer timestamp than the prior Stage 2 INCLUDE)
    container.screening.insertHumanDecision(projectId, {
      id: `hd-s2-excl-${pReExcluded}`, projectId, recordId: pReExcluded, stage: 'STAGE_2', mode: 'STANDARD',
      sampleId: null, decision: 'EXCLUDE', primaryCode: 'EC-6', allCodes: ['EC-6'],
      qaScoresJson: null, qaTotal: null, qaBand: null, rationale: 'Manually excluded due to EC-6',
      protocolVersionId: proto.id, createdAt: '2026-01-05T00:00:00Z',
    });

    const afterWb = (await (await handleGetCodingWorkbench(
      projectId, new Request(`http://127.0.0.1/api/projects/${projectId}/coding`), container
    )).json()) as CodingWorkbenchData;
    expect(afterWb.stats.totalRecords).toBe(1);
    expect(afterWb.stats.codedCount).toBe(1);
    expect(afterWb.filterCounts?.ALL).toBe(1);
    expect(afterWb.filterCounts?.NO_R_EC6).toBe(1);
    expect(filterCodingQueueItems(afterWb.items, 'NO_R_EC6', []).map((i) => i.record.id)).toEqual([pKeep]);

    const wideAfter = exportCodingWideCsv(container, projectId);
    const longAfter = exportCodingLongCsv(container, projectId);
    expect(wideAfter).toContain(pKeep);
    expect(wideAfter).not.toContain(pReExcluded);
    expect(longAfter).toContain(pKeep);
    expect(longAfter).not.toContain(pReExcluded);

    expect(container.reporting.getRmnSynthesisData(projectId).map((r) => r.recordId)).toEqual([pKeep]);

    const afterPrisma = container.reporting.getPrismaFlowData(projectId, proto.id);
    expect(Array.from(afterPrisma.finalIncludedRecordIds)).toEqual([pKeep]);
    expect(Array.from(afterPrisma.codedRecordIds ?? [])).toEqual([pKeep]);
    expect(afterPrisma.rmnLatencyCounts).toEqual({ R: 0, M: 0, N: 1 });

    expect(loadIndependentCoreCheckState(container, projectId).eligibleCandidates.map((c) => c.id)).toEqual([pKeep]);
    expect(container.coding.listByRecordId(projectId, pReExcluded)).toHaveLength(1);
  });
});
