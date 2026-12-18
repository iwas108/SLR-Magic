import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createManualRecord } from '@/application/use-cases/manual-and-v1-import-use-cases';
import { createProject } from '@/application/use-cases/project-use-cases';
import { projectWorkflowConfigKey } from '@/application/use-cases/project-workflow-use-cases';
import { seedProtocolFromDocs } from '@/application/use-cases/protocol-use-cases';
import { importSecondSourcePreview } from '@/application/use-cases/snowball-second-source-import';
import { fetchSecondSourceCitations } from '@/application/use-cases/snowball-second-source-use-cases';
import {
  closeSnowballIteration,
  executeSnowballImport,
  getSnowballWorkbench,
  openNextSnowballIteration,
} from '@/application/use-cases/snowball-use-cases';
import { MISSING_BENCHMARK_STUDIES } from '@/domain/snowballing/missing-benchmarks';
import { HttpSecondSourceClient } from '@/infra/citations/second-source-client';
import { createContainer, type AppContainer } from '@/infra/container';

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('Stage 11 snowballing application hardening', () => {
  let container: AppContainer;
  let projectId: string;

  beforeEach(async () => {
    container = await createContainer({ dbPath: ':memory:' });
    const proj = createProject(container, { name: 'Clinical Snowball', domainContext: 'clinical_trials' });
    if (!proj.ok) throw new Error('proj');
    projectId = proj.value.id;
  });

  afterEach(() => { container.close(); });

  it('writes INVALID & DUP_WITHIN_FILE record_sources, records 0-citation chases, opens next iteration, and honors stage2Enabled=false + hitl_decisions', async () => {
    const pvRes = seedProtocolFromDocs(container, projectId);
    if (!pvRes.ok) throw new Error('protocol');
    const pvId = pvRes.value.id;
    const now = container.clock.nowIso();
    container.appSettings.set(
      projectWorkflowConfigKey(projectId),
      { enabledStages: { stage1: true, stage2: false, stage3: true, stage4: true } },
      now
    );

    const rec = createManualRecord(container, projectId, { title: 'Stage 1 Seed', authors: 'A', year: '2024', doi: '10.1000/s1seed' });
    if (!rec.ok || !rec.value.recordId) throw new Error('rec');
    const seedId = rec.value.recordId;
    container.hitlDecisions.insertDecision(projectId, {
      id: 'hd_hitl_1',
      projectId,
      paperId: seedId,
      protocolVersionId: pvId,
      reviewerId: 'r1',
      track: 'TRACK_A_BLIND',
      stage: 1,
      decision: 'INCLUDE',
      rationale: 'ok',
      extracted: {},
      quality: {},
      verifiedQuotes: [],
      provenanceBadge: 'HUMAN_VERIFIED',
      signedAt: now,
    });

    const wb1 = await getSnowballWorkbench(container, projectId);
    expect(wb1.ok && wb1.value.seeds.map((s) => s.recordId)).toEqual([seedId]);

    // Import with 1 blank-title INVALID row + 2 duplicate-title rows
    const csv = 'Title,Authors,Year,DOI\n"",A,2020,\n"Dup Study",B,2021,10.1/d1\n"Dup Study",B,2021,10.1/d1';
    const imp1 = await executeSnowballImport(container, projectId, { seedRecordId: seedId, direction: 'BACKWARD', fileName: 'b.csv', fileContent: csv });
    expect(imp1.ok).toBe(true);
    const rsRows = container.dbHandle.sqlite.prepare('SELECT status FROM record_sources WHERE project_id = ?').all(projectId) as Array<{ status: string }>;
    expect(rsRows.map((r) => r.status).sort()).toEqual(['DUP_WITHIN_FILE', 'INVALID', 'PRIMARY', 'PRIMARY']);

    // 0-citation self-citation forward chase still marks seed as Chased
    const imp2 = await executeSnowballImport(container, projectId, {
      seedRecordId: seedId, direction: 'FORWARD', fileName: 'f.csv',
      fileContent: 'Title,Authors,Year,DOI\n"Stage 1 Seed",A,2024,10.1000/s1seed',
    });
    expect(imp2.ok).toBe(true);
    const wb2 = await getSnowballWorkbench(container, projectId);
    expect(wb2.ok && wb2.value.seeds[0]?.isChased).toBe(true);

    // Close & Start Iteration N+1
    const closed = await closeSnowballIteration(container, projectId);
    expect(closed.ok && closed.value.isOpen).toBe(false);
    const reopened = await openNextSnowballIteration(container, projectId);
    expect(reopened.ok && reopened.value.isOpen && reopened.value.activeIteration === 2).toBe(true);
  });

  it('fetches OpenAlex 3rd source, deduplicates before Crossref, attributes Crossref errors, preserves non-DOI S2, and defaults Protocol §8 off for non-Edge-DT', async () => {
    const now = container.clock.nowIso();
    const rec = createManualRecord(container, projectId, { title: 'Seed Two', authors: 'A', year: '2024', doi: '10.1000/seed2' });
    const existing = createManualRecord(container, projectId, { title: 'Existing Paper', authors: 'B', year: '2020', doi: '10.1000/exist2' });
    if (!rec.ok || !rec.value.recordId || !existing.ok || !existing.value.recordId) throw new Error('rec');
    const seedId = rec.value.recordId;
    container.dbHandle.sqlite
      .prepare(`INSERT INTO human_decisions (id, project_id, record_id, stage, mode, decision, rationale, created_at) VALUES ('hd_s2', ?, ?, 'STAGE_2', 'STANDARD', 'INCLUDE', 'ok', ?)`)
      .run(projectId, seedId, now);

    let crossrefCallsForExisting = 0;
    const bench = MISSING_BENCHMARK_STUDIES[0]!;
    const client = new HttpSecondSourceClient({
      openCitationsMinIntervalMs: 0, semanticScholarMinIntervalMs: 0, crossrefMinIntervalMs: 0, maxRetries: 0,
      fetchFn: async (input) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.includes('opencitations.net/index/v2/references')) {
          return jsonRes([{ cited: 'doi:10.1000/exist2', creation: '2020' }, { cited: 'doi:10.1000/cr_fail', creation: '2022' }]);
        }
        if (url.includes('opencitations.net/index/v2/citations')) return jsonRes([]);
        if (url.includes('semanticscholar.org/graph/v1/paper/DOI:10.1000%2Fseed2/references')) {
          return jsonRes({ data: [{ citedPaper: { title: 'No DOI S2 Study', year: 2021, publicationTypes: ['Review'] } }] });
        }
        if (url.includes('semanticscholar.org/graph/v1/paper/DOI:10.1000%2Fseed2/citations')) return jsonRes({ data: [] });
        if (url.includes('semanticscholar.org/graph/v1/paper/batch')) return jsonRes([]);
        if (url.includes('api.openalex.org/works/https://doi.org/10.1000%2Fseed2')) {
          return jsonRes({ id: 'https://openalex.org/W500', referenced_works: ['https://openalex.org/W501'] });
        }
        if (url.includes('filter=openalex:W501')) {
          return jsonRes({ results: [{ doi: `https://doi.org/${bench.doi}`, title: bench.title, publication_year: bench.year, type: 'review', language: 'de', abstract_inverted_index: { Edge: [0], twin: [1] } }] });
        }
        if (url.includes('filter=cites:W500')) return jsonRes({ results: [] });
        if (url.includes('api.crossref.org/works/10.1000%2Fexist2')) { crossrefCallsForExisting += 1; return jsonRes({}, 404); }
        if (url.includes('api.crossref.org/works/10.1000%2Fcr_fail')) return jsonRes({}, 500);
        return jsonRes({}, 404);
      },
    });

    const deps = { ...container, secondSourceClient: client };
    const prevRes = await fetchSecondSourceCitations(deps, projectId);
    expect(prevRes.ok).toBe(true);
    if (!prevRes.ok) return;
    expect(crossrefCallsForExisting).toBe(0);
    expect(prevRes.value.enableProtocol8Filter).toBe(false);
    expect(prevRes.value.filteredTotalCount).toBe(0);
    expect(prevRes.value.perSeed[0]?.openAlexBackward).toBe(1);
    expect(prevRes.value.perSeed[0]?.errors.length).toBeGreaterThan(0);

    const impRes = await importSecondSourcePreview(deps, projectId, { fetchRunId: prevRes.value.fetchRunId });
    expect(impRes.ok).toBe(true);
    // Non-Edge-DT project must NOT auto-tag Edge-DT benchmark
    const tags = container.dbHandle.sqlite.prepare('SELECT tag FROM record_tags WHERE project_id = ?').all(projectId);
    expect(tags).toHaveLength(0);
  });
});
