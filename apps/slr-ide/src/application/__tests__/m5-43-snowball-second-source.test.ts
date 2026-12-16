import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { HttpSecondSourceClient } from '@/infra/citations/second-source-client';
import { getIdentificationOverview } from '../use-cases/dedupe-and-records-use-cases';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { getPrismaFlowDiagram } from '../use-cases/reporting-use-cases';
import { createSearchEntry, importBatchToProject } from '../use-cases/search-and-import-use-cases';
import { importSecondSourcePreview } from '../use-cases/snowball-second-source-import';
import { fetchSecondSourceCitations } from '../use-cases/snowball-second-source-use-cases';
import { getSnowballWorkbench } from '../use-cases/snowball-use-cases';

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('M5.43 Second-source citation fetch, preview, import & PRISMA accounting', () => {
  let container: AppContainer;
  let projectId: string;

  beforeEach(async () => {
    container = await createContainer({ dbPath: ':memory:' });
    const proj = createProject(container, { name: 'M5.43 Second Source Project' });
    if (!proj.ok) throw new Error('Project creation failed');
    projectId = proj.value.id;
    const seedRes = seedProtocolFromDocs(container, projectId);
    if (!seedRes.ok) throw new Error('Protocol seed failed');
    const freezeRes = freezeProtocol(container, projectId, seedRes.value.id);
    if (!freezeRes.ok) throw new Error('Protocol freeze failed');
  });

  afterEach(() => {
    container.close();
  });

  it('previews OpenCitations + S2 + Crossref without importing, then creates per-source/direction batches, search logs, links, and closes PRISMA', async () => {
    const sDb = createSearchEntry(container, projectId, {
      sourceDb: 'Scopus',
      searchArm: 'S1',
      searchDate: '2026-10-15',
      hitsReported: 3,
    });
    if (!sDb.ok) throw new Error('Search creation failed');
    const imp = importBatchToProject(container, projectId, {
      searchId: sDb.value.id,
      format: 'GENERIC_CSV',
      fileName: 'db_baseline.csv',
      fileContent: [
        'title,authors,year,doi,abstract',
        '"Seed With DOI","Alice",2021,"10.1000/seed1","Seed abstract"',
        '"Seed No DOI","Bob",2020,"","Missing DOI seed"',
        '"Already In DB","Carol",2019,"10.1000/existing","Already present paper"',
      ].join('\n'),
    });
    if (!imp.ok) throw new Error('Baseline import failed');
    const records = container.identification.listRecords(projectId);
    const seedWithDoi = records.find((r) => r.doiNorm === '10.1000/seed1')!;
    const nowIso = container.clock.nowIso();
    const insertSeedDecision = container.dbHandle.sqlite.prepare(
      `INSERT INTO human_decisions (id, project_id, record_id, stage, mode, decision, rationale, created_at) VALUES (?, ?, ?, 'STAGE_2', 'STANDARD', 'INCLUDE', 'Confirmed seed', ?)`
    );
    for (const r of records) {
      if (r.doiNorm === '10.1000/existing') continue;
      insertSeedDecision.run(`hd_seed_${r.id}`, projectId, r.id, nowIso);
    }
    container.appSettings.set('unpaywall_config', { contactEmail: 'review@example.org' }, nowIso);

    const client = new HttpSecondSourceClient({
      openCitationsMinIntervalMs: 0,
      semanticScholarMinIntervalMs: 0,
      crossrefMinIntervalMs: 0,
      fetchFn: async (input) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.includes('opencitations.net/index/v2/references/doi:10.1000%2Fseed1')) {
          return jsonRes([
            { cited: 'doi:10.1000/existing', creation: '2019' },
            { cited: 'doi:10.1000/shared_back', creation: '2020' },
            { cited: 'doi:10.1000/review_doc', creation: '2020' },
          ]);
        }
        if (url.includes('opencitations.net/index/v2/citations/doi:10.1000%2Fseed1')) {
          return jsonRes([{ citing: 'doi:10.1000/oc_only_fwd', creation: '2023' }]);
        }
        if (url.includes('semanticscholar.org/graph/v1/paper/DOI:10.1000%2Fseed1/references')) {
          return jsonRes({
            data: [{
              citedPaper: {
                externalIds: { DOI: '10.1000/shared_back' },
                title: 'Shared Backward Study',
                authors: [{ name: 'Dan' }],
                year: 2020,
                venue: 'Conf',
                abstract: 'Full S2 abstract.',
                publicationTypes: ['Conference'],
              },
            }],
          });
        }
        if (url.includes('semanticscholar.org/graph/v1/paper/DOI:10.1000%2Fseed1/citations')) {
          return jsonRes({
            data: [{
              citingPaper: {
                externalIds: { DOI: '10.1000/s2_cr_fallback' },
                title: 'Needs Crossref Abstract',
                authors: [{ name: 'Eve' }],
                year: 2024,
                venue: null,
                abstract: null,
                publicationTypes: ['JournalArticle'],
              },
            }],
          });
        }
        if (url.includes('semanticscholar.org/graph/v1/paper/batch')) {
          return jsonRes([null, { externalIds: { DOI: '10.1000/review_doc' }, title: 'Literature Review', publicationTypes: ['Review'] }]);
        }
        if (url.includes('api.crossref.org/works/10.1000%2Fs2_cr_fallback')) {
          return jsonRes({ message: { DOI: '10.1000/s2_cr_fallback', 'container-title': ['Crossref Venue'], abstract: '<jats:p>Filled from Crossref.</jats:p>', type: 'journal-article', language: 'en' } });
        }
        if (url.includes('api.crossref.org/works/10.1000%2Foc_only_fwd')) {
          return jsonRes({ message: { DOI: '10.1000/oc_only_fwd', title: ['German Study'], type: 'journal-article', language: 'de' } });
        }
        if (url.includes('api.crossref.org/works/10.1000%2Fexisting')) {
          return jsonRes({ message: { DOI: '10.1000/existing', title: ['Already In DB'], type: 'journal-article', language: 'en' } });
        }
        return jsonRes({}, 404);
      },
    });

    const deps = {
      clock: container.clock,
      projects: container.projects,
      snowball: container.snowball,
      identification: container.identification,
      auditEvents: container.auditEvents,
      appSettings: container.appSettings,
      secondSourceClient: client,
      vaultSession: container.vaultSession,
    };

    const previewRes = await fetchSecondSourceCitations(deps, projectId);
    expect(previewRes.ok).toBe(true);
    if (!previewRes.ok) return;

    const p = previewRes.value;
    expect(p.seedsQueriedCount).toBe(1);
    expect(p.seedsSkippedNoDoiCount).toBe(1);
    expect(p.totalUniqueDois).toBe(5);
    expect(p.newDoisCount).toBe(2);
    expect(p.alreadyPresentCount).toBe(1);
    expect(p.filteredDocTypeCount).toBe(1);
    expect(p.filteredLanguageCount).toBe(1);
    expect(p.missingMetadataOrAbstractCount).toBe(0);
    // Nothing imported before clicking "Import new records"
    expect(container.identification.listRecords(projectId)).toHaveLength(3);
    const rawCountRow = container.dbHandle.sqlite
      .prepare('SELECT COUNT(*) as n FROM snowball_raw_responses WHERE project_id = ?')
      .get(projectId) as { n: number };
    expect(rawCountRow.n).toBeGreaterThanOrEqual(7);

    const impSecond = await importSecondSourcePreview(deps, projectId, { fetchRunId: p.fetchRunId });
    expect(impSecond.ok).toBe(true);
    if (!impSecond.ok) return;
    expect(impSecond.value.batchesCreated).toBe(4);
    expect(impSecond.value.totalNewRecords).toBe(2);
    expect(impSecond.value.totalDuplicatesMatched).toBe(2);
    expect(impSecond.value.totalAutomationRemoved).toBe(2);
    expect(impSecond.value.totalLinksCreated).toBe(3);

    // Double import blocked
    const dupImp = await importSecondSourcePreview(deps, projectId, { fetchRunId: p.fetchRunId });
    expect(dupImp.ok).toBe(false);

    const linkCountRow = container.dbHandle.sqlite
      .prepare('SELECT COUNT(*) as n FROM snowball_links WHERE project_id = ?')
      .get(projectId) as { n: number };
    expect(linkCountRow.n).toBe(3);

    const wb = await getSnowballWorkbench(deps, projectId);
    expect(wb.ok).toBe(true);
    if (wb.ok) {
      expect(wb.value.iterations.map((i) => i.direction).sort()).toEqual(['BACKWARD', 'BACKWARD', 'FORWARD', 'FORWARD']);
      const seedEntry = wb.value.seeds.find((s) => s.recordId === seedWithDoi.id);
      expect(seedEntry?.backwardCount).toBeGreaterThanOrEqual(1);
      expect(seedEntry?.forwardCount).toBeGreaterThanOrEqual(1);
    }

    const overview = getIdentificationOverview(container, projectId);
    if (!overview.ok) throw new Error('Overview failed');
    const secSearches = overview.value.searches.filter((s) => s.sourceDb === 'Citation chasing');
    expect(secSearches.map((s) => s.platformInterface).sort()).toEqual([
      'OpenCitations Index v2',
      'OpenCitations Index v2',
      'Semantic Scholar Graph API',
      'Semantic Scholar Graph API',
    ]);
    expect(secSearches.every((s) => s.filters === 'Protocol §8: Article or Conference paper, English')).toBe(true);

    const prismaRes = getPrismaFlowDiagram(container, projectId);
    expect(prismaRes.ok).toBe(true);
    if (prismaRes.ok) {
      expect(prismaRes.value.metrics.reconciliation.otherIdentificationDiff).toBe(0);
      expect(prismaRes.value.metrics.reconciliation.otherScreeningDiff).toBe(0);
      expect(prismaRes.value.metrics.reconciliation.otherRetrievalDiff).toBe(0);
      expect(prismaRes.value.metrics.reconciliation.otherEligibilityDiff).toBe(0);
      expect(prismaRes.value.metrics.otherMethodsRecordsIdentified).toBe(6);
      expect(prismaRes.value.metrics.otherMethodsAutomationRemoved).toBe(2);
      expect(prismaRes.value.metrics.otherMethodsDuplicatesRemoved).toBe(2);
      expect(prismaRes.value.metrics.otherMethodsUniqueRecords).toBe(2);
    }
  });
});
