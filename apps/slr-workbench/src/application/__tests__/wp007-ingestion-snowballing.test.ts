import { describe, expect, it } from 'vitest';
import { createContainer } from '@/infra/container';
import { HttpSecondSourceClient } from '@/infra/citations/second-source-client';
import { findProjectBenchmarkMatch } from '@/domain/snowballing/missing-benchmarks';
import { createProject } from '../use-cases/project-use-cases';
import {
  createSearchEntry,
  importBatchToProject,
} from '../use-cases/search-and-import-use-cases';
import { listProjectRecords } from '../use-cases/dedupe-and-records-use-cases';

describe('WP-007 Multi-context ingestion, deduplication, and snowballing clients', () => {
  it('ingests RFC4180 CSV with BOM/multiline quotes, RIS, and BibTeX with strict project isolation', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    try {
      const p1 = createProject(container, {
        name: 'Clinical Sepsis Review',
        domainContext: 'biomedical_clinical',
      });
      const p2 = createProject(container, {
        name: 'Social Policy Review',
        domainContext: 'social_sciences',
      });
      expect(p1.ok && p2.ok).toBe(true);
      if (!p1.ok || !p2.ok) return;

      const s1 = createSearchEntry(container, p1.value.id, {
        sourceDb: 'Scopus',
        searchArm: 'S1',
        searchDate: '2026-01-10',
        hitsReported: 2,
      });
      const s2 = createSearchEntry(container, p1.value.id, {
        sourceDb: 'IEEE Xplore',
        searchArm: 'S2',
        searchDate: '2026-01-10',
        hitsReported: 2,
      });
      expect(s1.ok && s2.ok).toBe(true);
      if (!s1.ok || !s2.ok) return;

      const bomCsv =
        '\uFEFFAuthors,Title,Year,Source title,DOI,Abstract,Document Type\n' +
        '"Alpha, A.","Sepsis ""Early"" Diagnosis\nwith Procalcitonin",2025,"Lancet","10.1016/j.sepsis.2025.01","Line 1\nLine 2 abstract.","Article"\n';

      const csvRes = importBatchToProject(container, p1.value.id, {
        searchId: s1.value.id,
        fileName: 'scopus.csv',
        fileContent: bomCsv,
      });
      expect(csvRes.ok && csvRes.value.batch.rowsInserted).toBe(1);

      const risContent = [
        'TY  - JOUR',
        'TI  - Sepsis "Early" Diagnosis with Procalcitonin',
        'AU  - Alpha, A.',
        'PY  - 2025',
        'DO  - https://doi.org/10.1016/J.SEPSIS.2025.01',
        'ER  - ',
      ].join('\n');
      const risRes = importBatchToProject(container, p1.value.id, {
        searchId: s2.value.id,
        fileName: 'dup.ris',
        fileContent: risContent,
      });
      expect(risRes.ok && risRes.value.batch.rowsDupExisting).toBe(1);

      const bibContent = `@article{soc2025,
        title = {Universal Basic Income Outcomes},
        author = {Gamma, G.},
        year = {2025},
        doi = {10.1000/ubi.2025.01},
        journal = {Policy J}
      }`;
      const p2Search = createSearchEntry(container, p2.value.id, {
        sourceDb: 'Web of Science',
        searchArm: 'S1',
        searchDate: '2026-01-10',
        hitsReported: 1,
      });
      expect(p2Search.ok).toBe(true);
      if (!p2Search.ok) return;

      const bibRes = importBatchToProject(container, p2.value.id, {
        searchId: p2Search.value.id,
        fileName: 'policy.bib',
        fileContent: bibContent,
      });
      expect(bibRes.ok && bibRes.value.batch.rowsInserted).toBe(1);

      const p1Records = listProjectRecords(container, p1.value.id);
      const p2Records = listProjectRecords(container, p2.value.id);
      expect(p1Records.ok && p1Records.value.records).toHaveLength(1);
      expect(p2Records.ok && p2Records.value.records).toHaveLength(1);

      expect(
        findProjectBenchmarkMatch({
          title: 'Cross-scale generative adversarial learning networks',
          doi: '10.1016/j.icheatmasstransfer.2025.109878',
        })
      ).toBeNull();
    } finally {
      container.close();
    }
  });

  it('exercises OpenCitations, Semantic Scholar, and Crossref with 429/503 backoff', async () => {
    const sleepCalls: number[] = [];
    let ocAttempts = 0;

    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('api.opencitations.net')) {
        ocAttempts += 1;
        if (ocAttempts === 1) {
          return new Response('', { status: 429, headers: { 'retry-after': '1' } });
        }
        return new Response(JSON.stringify([{ cited: 'doi:10.1000/ref1' }]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('api.semanticscholar.org') && url.includes('/paper/DOI:')) {
        return new Response(JSON.stringify({ data: [{ citedPaper: { title: 'Ref 1' } }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('api.crossref.org')) {
        return new Response(
          JSON.stringify({ message: { title: ['Crossref Metadata'], DOI: '10.1000/ref1' } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('[]', { status: 200 });
    };

    const client = new HttpSecondSourceClient({
      fetchFn: mockFetch,
      sleepFn: async (ms) => {
        sleepCalls.push(ms);
      },
      nowMsFn: () => 1000,
      openCitationsMinIntervalMs: 0,
      semanticScholarMinIntervalMs: 0,
      crossrefMinIntervalMs: 0,
    });

    const oc = await client.fetchOpenCitationsEdges({
      seedDoi: '10.1000/seed',
      direction: 'BACKWARD',
    });
    expect(oc.httpStatus).toBe(200);
    expect(sleepCalls).toContain(1000);

    const s2 = await client.fetchSemanticScholarEdges({
      seedDoi: '10.1000/seed',
      direction: 'FORWARD',
    });
    expect(s2[0]?.httpStatus).toBe(200);

    const cr = await client.fetchCrossrefWork({ doi: '10.1000/ref1' });
    expect(cr.httpStatus).toBe(200);
  });
});
