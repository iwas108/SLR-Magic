import { describe, expect, it } from 'vitest';
import { SlrReviewBundleV2Schema } from '@slr-magic/contracts';
import { getPaperValidationIssuesV2 } from '../v2/paperValidationV2.js';
import { createSampleClinicalBundle } from '../../components/import/sampleClinicalBundle.js';
import { detectFieldDiscrepancies } from '../consensus/bundleMergeValidator.js';
import { buildConsensusIrrCsv } from '../consensus/irrCsvExport.js';
import { InMemorySessionStore } from '../../storage/inMemorySessionStore.js';

describe('Stage 8 Inter-Rater hardening', () => {
  it('validates dynamic Stage 3 options and minScore..maxScore ranges', () => {
    const optsProtocol = {
      qaRubric: [{ code: 'MMAT1', title: 'Q1', rubric: '0/1/2', options: [0, 1, 2] }],
    };
    const passPaper = {
      appraisal: {
        Human_Decision: 'INCLUDE',
        Human_Rationale: 'ok',
        Human_QA_Scores: { MMAT1: { value: 2, evidence: 'p. 2' } },
      },
    };
    expect(getPaperValidationIssuesV2(passPaper, { stage: 3, protocol: optsProtocol })).toEqual([]);

    const failPaper = {
      appraisal: {
        Human_Decision: 'INCLUDE',
        Human_Rationale: 'ok',
        Human_QA_Scores: { MMAT1: { value: 5, evidence: 'p. 2' } },
      },
    };
    expect(getPaperValidationIssuesV2(failPaper, { stage: 3, protocol: optsProtocol })[0]).toContain('0, 1, 2');

    const rangeProtocol = {
      qaRubric: [{ code: 'Q1', title: 'Q1', rubric: '1..5', minScore: 1, maxScore: 5 }],
    };
    expect(
      getPaperValidationIssuesV2(
        { appraisal: { Human_Decision: 'INCLUDE', Human_Rationale: 'ok', Human_QA_Scores: { Q1: { value: 4, evidence: 'x' } } } },
        { stage: 3, protocol: rangeProtocol },
      ),
    ).toEqual([]);
  });

  it('produces a schema-valid v2.0 sampleClinicalBundle', () => {
    const { metadata } = createSampleClinicalBundle();
    const parsed = SlrReviewBundleV2Schema.safeParse(metadata.originalBundle);
    expect(parsed.success).toBe(true);
  });

  it('compares multi_enum values order-insensitively in detectFieldDiscrepancies', () => {
    const protocol = { codebook: { fields: [{ key: 'outcomes', label: 'Outcomes', type: 'multi_enum' }] } };
    const sameOrderDiff = detectFieldDiscrepancies(4, protocol, [
      { decision: 'INCLUDE', extracted: { outcomes: ['HbA1c', 'TIR'] } },
      { decision: 'INCLUDE', extracted: { outcomes: ['TIR', 'HbA1c'] } },
    ]);
    expect(sameOrderDiff).toEqual([]);

    const realDiff = detectFieldDiscrepancies(4, protocol, [
      { decision: 'INCLUDE', extracted: { outcomes: ['HbA1c'] } },
      { decision: 'INCLUDE', extracted: { outcomes: ['TIR'] } },
    ]);
    expect(realDiff).toHaveLength(1);
  });

  it('cleans up orphan pdfBlobs in updateSessionData and exports consensus IRR CSV', async () => {
    const store = new InMemorySessionStore();
    const created = await store.createSession('test.slr-review', [
      { Paper_ID: 'P1', Title: 'One' },
      { Paper_ID: 'P2', Title: 'Two' },
    ], { format: 'slr-review', stage: 2 });

    await store.saveSessionPdfBlobs(created.id, new Map([
      ['P1', { fileName: 'p1.pdf', sha256: 'a', bytes: new Uint8Array([1]) }],
      ['P2', { fileName: 'p2.pdf', sha256: 'b', bytes: new Uint8Array([2]) }],
    ]));
    await store.updateSessionData(created.id, { format: 'slr-review', stage: 2 }, [{ Paper_ID: 'P1', Title: 'One' }]);
    expect(await store.getPaperPdfBlob(created.id, 'P1')).not.toBeNull();
    expect(await store.getPaperPdfBlob(created.id, 'P2')).toBeNull();

    const csv = buildConsensusIrrCsv({
      projectId: 'proj1',
      stage: 1,
      percentAgreement: 0.5,
      cohensKappa: 0,
      fleissKappa: null,
      krippendorffAlpha: null,
      reviewerIds: ['rev-a', 'rev-b'],
      rows: [{
        paperId: 'P1',
        title: 'Paper One',
        status: 'DISAGREEMENT',
        fieldDiscrepancies: [],
        reviewerEntries: [
          { reviewerId: 'rev-a', decision: 'INCLUDE' },
          { reviewerId: 'rev-b', decision: 'EXCLUDE' },
        ],
        initialResolution: { decision: '', rationale: '' },
      }],
    }, { P1: { decision: 'INCLUDE', rationale: 'Tie broken' } });
    expect(csv).toContain('P1');
    expect(csv).toContain('Tie broken');
  });
});
