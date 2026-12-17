import { describe, expect, it } from 'vitest';
import { resolveMissingDoisBatch } from '@/application/use-cases/batch-doi-resolver-use-cases';
import { listProjectRecords, resolveDuplicatePair } from '@/application/use-cases/dedupe-and-records-use-cases';
import { createManualRecord } from '@/application/use-cases/manual-and-v1-import-use-cases';
import { createProject } from '@/application/use-cases/project-use-cases';
import { createProtocolFromStarterTemplate } from '@/application/use-cases/custom-protocol-use-cases';
import { updateRecordDoi } from '@/application/use-cases/record-doi-use-cases';
import { exportRecordsCsv } from '@/application/use-cases/records-export-use-cases';
import { getStudyGroupingDetail } from '@/application/use-cases/study-grouping-use-cases';
import { freezeProtocol } from '@/application/use-cases/protocol-use-cases';
import { createContainer } from '@/infra/container';

describe('Stage 4 Identification Hardening (Records, Dedupe, DOI Resolver, Study Grouping)', () => {
  it('excludes merged dupes from EMPTY_DOI, clears doi_source after DOI removal, invalidates dedupe cache, and supports MERGE_A_INTO_B', async () => {
    const c = await createContainer({ dbPath: ':memory:' });
    const pRes = createProject(c, { name: 'Stage 4 Project', description: 'Ident' });
    expect(pRes.ok).toBe(true);
    if (!pRes.ok) return;
    const pid = pRes.value.id;

    c.appSettings.set(`identification.dedupe_candidates.${pid}`, { candidates: [{ recordAId: 'x', recordBId: 'y', similarityScore: 0.9 }] }, c.clock.nowIso());
    const r1 = createManualRecord(c, pid, { title: 'Autonomous Edge Digital Twin Paper One', year: '2025', doi: '10.1000/one' });
    const r2 = createManualRecord(c, pid, { title: 'Autonomous Edge Digital Twin Paper Two', year: '2025' });
    expect(r1.ok && r2.ok && Boolean(r1.value.recordId) && Boolean(r2.value.recordId)).toBe(true);
    if (!r1.ok || !r2.ok || !r1.value.recordId || !r2.value.recordId) return;
    const id1 = r1.value.recordId;
    const id2 = r2.value.recordId;

    // Cache invalidated on import
    expect(c.appSettings.get(`identification.dedupe_candidates.${pid}`)).toBeNull();

    // Update DOI manually then clear it -> doi_source should become '' in CSV
    expect(updateRecordDoi(c, pid, { recordId: id2, doi: '10.1000/manual' }).ok).toBe(true);
    expect(updateRecordDoi(c, pid, { recordId: id2, doi: '' }).ok).toBe(true);
    const csv = exportRecordsCsv(c, pid);
    expect(csv).toContain(`${id2},Autonomous Edge Digital Twin Paper Two`);
    expect(csv.split('\r\n').find((line) => line.startsWith(id2))?.endsWith(',,CANONICAL')).toBe(true);

    // Merge id2 (empty DOI) into id1 via MERGE_A_INTO_B -> EMPTY_DOI filter must NOT show merged id2
    const mergeRes = resolveDuplicatePair(c, pid, {
      recordAId: id2,
      recordBId: id1,
      action: 'MERGE_A_INTO_B',
      reason: 'Same study',
    });
    expect(mergeRes.ok).toBe(true);

    const emptyDoiRes = listProjectRecords(c, pid, { status: 'EMPTY_DOI' });
    expect(emptyDoiRes.ok).toBe(true);
    if (emptyDoiRes.ok) {
      expect(emptyDoiRes.value.records.some((r) => r.id === id2)).toBe(false);
    }
  });

  it('uses latest Stage 2 decision for Study Grouping candidates and resolves missing DOIs politely via OpenAlex/Crossref', async () => {
    const c = await createContainer({ dbPath: ':memory:' });
    const pRes = createProject(c, { name: 'SG & DOI', description: 'Test' });
    expect(pRes.ok).toBe(true);
    if (!pRes.ok) return;
    const pid = pRes.value.id;

    const pvRes = createProtocolFromStarterTemplate(c, pid, { templateId: 'pico_clinical' });
    expect(pvRes.ok).toBe(true);
    if (!pvRes.ok) return;
    expect(freezeProtocol(c, pid, pvRes.value.id).ok).toBe(true);

    const r1 = createManualRecord(c, pid, { title: 'Clinical Diagnostic Accuracy Benchmark Study', year: '2025' });
    const r2 = createManualRecord(c, pid, { title: 'Reverted Screening Paper Should Not Appear', year: '2025' });
    expect(r1.ok && r2.ok && Boolean(r1.value.recordId) && Boolean(r2.value.recordId)).toBe(true);
    if (!r1.ok || !r2.ok || !r1.value.recordId || !r2.value.recordId) return;
    const id1 = r1.value.recordId;
    const id2 = r2.value.recordId;

    // r2 was INCLUDE first, then reverted to EXCLUDE later
    c.screening.insertHumanDecision(pid, {
      id: 'hd1', projectId: pid, recordId: id1, stage: 'STAGE_2', mode: 'STANDARD', sampleId: null,
      decision: 'INCLUDE', primaryCode: null, allCodes: [], rationale: 'Included',
      qaScoresJson: null, qaTotal: null, qaBand: null, createdAt: '2026-01-01T00:00:00.000Z',
    });
    c.screening.insertHumanDecision(pid, {
      id: 'hd2-old', projectId: pid, recordId: id2, stage: 'STAGE_2', mode: 'STANDARD', sampleId: null,
      decision: 'INCLUDE', primaryCode: null, allCodes: [], rationale: 'Initial',
      qaScoresJson: null, qaTotal: null, qaBand: null, createdAt: '2026-01-01T00:00:00.000Z',
    });
    c.screening.insertHumanDecision(pid, {
      id: 'hd2-new', projectId: pid, recordId: id2, stage: 'STAGE_2', mode: 'STANDARD', sampleId: null,
      decision: 'EXCLUDE', primaryCode: 'EC1', allCodes: ['EC1'], rationale: 'Reverted',
      qaScoresJson: null, qaTotal: null, qaBand: null, createdAt: '2026-01-02T00:00:00.000Z',
    });

    const sg = getStudyGroupingDetail(c, pid, id1);
    expect(sg.ok).toBe(true);
    if (sg.ok) {
      expect(sg.value.candidatePrimaryRecords.some((r) => r.id === id2)).toBe(false);
    }

    const mockFetch: typeof fetch = async (url) => {
      const s = String(url);
      if (s.includes('api.openalex.org') && s.includes('Clinical')) {
        return new Response(JSON.stringify({
          results: [{ doi: 'https://doi.org/10.1000/resolved.1', title: 'Clinical Diagnostic Accuracy Benchmark Study', publication_year: 2025 }],
        }), { status: 200 });
      }
      return new Response(JSON.stringify({ results: [], message: { items: [] } }), { status: 200 });
    };

    const doiBatch = await resolveMissingDoisBatch(c, pid, { limit: 10, fetchFn: mockFetch });
    expect(doiBatch.ok).toBe(true);
    if (doiBatch.ok) {
      expect(doiBatch.value.resolved).toBe(1);
      expect(doiBatch.value.notFound).toBe(1);
    }
    expect(c.identification.findRecordById(pid, id1)?.doiNorm).toBe('10.1000/resolved.1');
  });
});
