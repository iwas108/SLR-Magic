import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { attachManualFullText } from '../use-cases/fulltext-use-cases';
import { createSimpleTestPdf } from './fixtures/m4-pdf-fixtures';
import { handleGetCodingWorkbench } from '@/api/coding-handlers';
import { exportCodingLongCsv, exportCodingWideCsv } from '../use-cases/coding-amendment-use-cases';
import { reviewCodingRecord } from '../use-cases/coding-review-use-cases';
import type { CodingRecordEntity, Stage4Payload } from '@/domain/coding/types';
import type { CodingWorkbenchData } from '@/ui/screens/coding/types';

async function seedIncludedPaper(container: AppContainer, projectId: string, title: string): Promise<string> {
  const res = createManualRecord(container, projectId, { title });
  if (!res.ok || !res.value.recordId) throw new Error(`Failed to create ${title}`);
  const recordId = res.value.recordId;
  await attachManualFullText(container, projectId, {
    recordId,
    fileName: `${recordId}.pdf`,
    rawContent: await createSimpleTestPdf(title, 'Fulltext body for incomplete blind isolation test.'),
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

describe('INCOMPLETE blind human coding isolation', () => {
  let container: AppContainer;

  beforeEach(async () => {
    container = await createContainer({ dbPath: ':memory:' });
  });

  afterEach(() => {
    container.close();
  });

  it('never replaces a valid AI coding in queue, R/M/N synthesis, exports, or PRISMA, and yields to a later full human review', async () => {
    const projRes = createProject(container, { name: 'Incomplete Blind Isolation' });
    if (!projRes.ok) throw new Error('Project creation failed');
    const projectId = projRes.value.id;

    const seedRes = seedProtocolFromDocs(container, projectId);
    if (!seedRes.ok) throw new Error('Protocol seed failed');
    const proto = seedRes.value;
    freezeProtocol(container, projectId, proto.id);

    const p1 = await seedIncludedPaper(container, projectId, 'Paper 1 - AI Valid + Blind Incomplete');
    const p2 = await seedIncludedPaper(container, projectId, 'Paper 2 - Blind Incomplete Only');

    const fullFields: Record<string, unknown> = {};
    for (const f of proto.codebook.fields) {
      if (f.type === 'item_list') fullFields[f.id] = { status: 'NR', items: [] };
      else if (f.type === 'measurement') fullFields[f.id] = { status: 'NR', value: '', unit: '', evidence_ids: [] };
      else fullFields[f.id] = { codes: [f.codes?.[0]?.code ?? 'NR'], evidence_ids: ['E1'] };
    }
    const aiPayload: Stage4Payload = {
      evidence: [{ id: 'E1', quote: 'Fulltext body for incomplete blind isolation test.', location: 'p.1', quote_verified: 'EXACT' }],
      fields: fullFields as Stage4Payload['fields'],
    };

    const aiRecord: CodingRecordEntity = {
      id: 'ai-p1',
      projectId,
      recordId: p1,
      protocolVersionId: proto.id,
      coderType: 'AI',
      coderId: 'mock-model',
      codebookVersion: proto.semver,
      codebookSha256: 'sha',
      promptTemplateId: 'stage4_v1',
      promptHash: 'h',
      llmAuditLogId: null,
      payload: aiPayload,
      validation: { status: 'VALID', flags: [], unverifiedQuotes: [] },
      derived: {
        status_LATENCY: 'R',
        status_MEMORY: 'N',
        status_ENERGY: 'N',
        status_THERMAL: 'N',
        status_NETWORK: 'N',
        status_COMPUTE_UTIL: 'N',
        status_SIZE_MASS: 'N',
        lowest_twin_tier: 'MCU',
        agri_label: 'Other',
        hil_flag: false,
      },
      status: 'VALID',
      supersededBy: null,
      createdAt: '2026-01-01T10:00:00Z',
    };
    container.coding.insertCodingRecord(projectId, aiRecord);

    // Save INCOMPLETE blind human codings (core fields only) on both p1 and p2
    const partialPayload: Stage4Payload = {
      evidence: [],
      fields: { twin_label: { codes: ['DT_SELF'], evidence_ids: [] } },
    };
    const incP1 = reviewCodingRecord(container, {
      projectId,
      recordId: p1,
      payload: partialPayload,
      reviewerId: 'researcher',
      protocolVersionId: proto.id,
    });
    const incP2 = reviewCodingRecord(container, {
      projectId,
      recordId: p2,
      payload: partialPayload,
      reviewerId: 'researcher',
      protocolVersionId: proto.id,
    });
    expect(incP1.status).toBe('INCOMPLETE');
    expect(incP2.status).toBe('INCOMPLETE');

    // 1. Repository: getCurrentByRecordId returns AI for p1, while coderType='HUMAN' still finds the INCOMPLETE row
    expect(container.coding.getCurrentByRecordId(projectId, p1)?.id).toBe('ai-p1');
    expect(container.coding.getCurrentByRecordId(projectId, p1, 'HUMAN')?.id).toBe(incP1.id);

    // 2. Queue: p1 keeps AI coding and AI_ONLY status; p2 stays uncoded; codedCount === 1
    const wbRes = await handleGetCodingWorkbench(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/coding`),
      container
    );
    const wb = (await wbRes.json()) as CodingWorkbenchData;
    const item1 = wb.items.find((i) => i.record.id === p1)!;
    const item2 = wb.items.find((i) => i.record.id === p2)!;
    expect(item1.codingRecord?.id).toBe('ai-p1');
    expect(item1.studyStatus).toBe('AI_ONLY');
    expect(item2.codingRecord?.id).toBe(incP2.id);
    expect(item2.studyStatus).toBe('IN_REVIEW');
    expect(wb.stats.codedCount).toBe(1);
    expect(wb.filterCounts?.CODED).toBe(1);
    expect(wb.filterCounts?.UNCODED).toBe(1);

    // 3. Exports: coding_wide and coding_long have 1 row for p1 (AI) and 0 rows for p2
    const wideCsv = exportCodingWideCsv(container, projectId);
    const wideLines = wideCsv.trim().split(/\r?\n/);
    expect(wideLines).toHaveLength(2);
    expect(wideLines[1]).toContain(p1);
    expect(wideLines[1]).toContain('AI');
    expect(wideCsv).not.toContain(p2);

    const longCsv = exportCodingLongCsv(container, projectId);
    expect(longCsv).toContain(p1);
    expect(longCsv).not.toContain(p2);

    // 4. R/M/N synthesis: 1 row (p1) with AI's statusLatency='R', not INCOMPLETE's 'N'
    const rmnRows = container.reporting.getRmnSynthesisData(projectId);
    expect(rmnRows).toHaveLength(1);
    expect(rmnRows[0]?.recordId).toBe(p1);
    expect(rmnRows[0]?.statusLatency).toBe('R');

    // 5. PRISMA flow & replication counts: 1 coded record (p1), R=1, M=0, N=0
    const prisma = container.reporting.getPrismaFlowData(projectId, proto.id);
    expect(Array.from(prisma.codedRecordIds ?? [])).toEqual([p1]);
    expect(prisma.rmnLatencyCounts).toEqual({ R: 1, M: 0, N: 0 });
    expect(container.reporting.getReplicationCounts(projectId).codedRecords).toBe(1);

    // 6. Later full human review supersedes INCOMPLETE and becomes coding of record
    const fullHuman = reviewCodingRecord(container, {
      projectId,
      recordId: p1,
      payload: aiPayload,
      reviewerId: 'researcher',
      protocolVersionId: proto.id,
    });
    expect(fullHuman.status).not.toBe('INCOMPLETE');
    expect(container.coding.getCurrentByRecordId(projectId, p1)?.id).toBe(fullHuman.id);

    const wbAfter = (await (await handleGetCodingWorkbench(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/coding`),
      container
    )).json()) as CodingWorkbenchData;
    const item1After = wbAfter.items.find((i) => i.record.id === p1)!;
    expect(item1After.codingRecord?.id).toBe(fullHuman.id);
    expect(item1After.studyStatus).toBe('VERIFIED');
    expect(exportCodingWideCsv(container, projectId)).toContain('HUMAN');
  });
});
