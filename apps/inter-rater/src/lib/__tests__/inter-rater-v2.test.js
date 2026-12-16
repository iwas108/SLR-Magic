import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  SignedConsensusBundleV2Schema,
  SlrReviewBundleV2Schema,
} from '@slr-magic/contracts';
import {
  canonicalJsonStringify,
  computeReviewBundleSha256,
  sha256Hex,
} from '../sha256.js';
import {
  computeQaSummaryV2,
  exportSlrReviewV2Bundle,
  getPaperValidationIssuesV2,
  isPaperCompleteV2,
  parseSlrReviewV2Bundle,
} from '../slrReviewV2.js';
import {
  buildConsensusWorkspace,
  buildSignedConsensusBundleV2,
  computeCohenKappa,
  computeFleissKappa,
  computeKrippendorffAlphaNominal,
  validateReviewerBundlesForMerge,
} from '../consensusV2.js';
import { InMemorySessionStore } from '../../StorageService.js';

function makeBaseProtocol(overrides = {}) {
  return {
    id: 'prot-v2-1',
    projectId: 'proj-m5',
    version: '1.0.0',
    status: 'FROZEN',
    domainContext: 'biomedical_clinical',
    researchQuestions: [{ id: 'RQ1', question: 'What clinical outcomes are reported?' }],
    inclusionCriteria: [{ id: 'IC1', text: 'Primary empirical clinical study' }],
    exclusionCriteria: [
      { id: 'EC-1', text: 'Secondary review or editorial' },
      { id: 'EC-2', text: 'Non-clinical simulation only' },
    ],
    codebook: {
      version: '2.0.0',
      fields: [
        {
          key: 'study_design',
          label: 'Study Design',
          description: 'Primary design',
          type: 'enum',
          required: true,
          enumValues: ['RCT', 'Cohort', 'Case Study'],
          requireQuoteGrounding: false,
        },
        {
          key: 'endpoints',
          label: 'Clinical Endpoints',
          description: 'Measured endpoints',
          type: 'multi_enum',
          required: true,
          enumValues: ['Mortality', 'Readmission', 'QoL'],
          requireQuoteGrounding: false,
        },
        {
          key: 'sample_size',
          label: 'Sample Size',
          description: 'Enrolled patients',
          type: 'number_with_unit',
          required: true,
          unit: 'patients',
          requireQuoteGrounding: false,
        },
        {
          key: 'multicenter',
          label: 'Multi-Center',
          description: 'Whether multi-center',
          type: 'boolean',
          required: true,
          requireQuoteGrounding: false,
        },
        {
          key: 'population_note',
          label: 'Population Note',
          description: 'Population summary',
          type: 'string',
          required: true,
          requireQuoteGrounding: false,
        },
        {
          key: 'primary_finding',
          label: 'Primary Finding',
          description: 'Quote-anchored outcome finding',
          type: 'quote_anchored_text',
          required: true,
          requireQuoteGrounding: true,
        },
      ],
    },
    consistencyRules: [],
    qaRubric: [
      { code: 'QA-1', title: 'Randomization', rubric: '1.0 explicit; 0.5 partial; 0.0 none', fatal: true },
      { code: 'QA-2', title: 'Blinding', rubric: '1.0 double-blind; 0.5 single; 0.0 none', fatal: false },
    ],
    qaThresholds: { highMin: 1.5, moderateMin: 1.0 },
    frozenAt: '2026-12-10T00:00:00Z',
    frozenHash: 'a'.repeat(64),
    ...overrides,
  };
}

function makeReviewBundle({ stage = 1, reviewerSlotId = 'rev-A', decisions = [] } = {}) {
  const base = {
    schemaVersion: '2.0.0',
    format: 'slr-review',
    projectId: 'proj-m5',
    protocol: makeBaseProtocol(),
    stage,
    reviewerSlotId,
    blindedRecords: [
      {
        paperId: 'p1',
        title: 'Randomized Trial Alpha',
        abstract: '120 patients enrolled across 3 hospitals.',
        year: 2025,
        doi: '10.1000/alpha',
      },
      {
        paperId: 'p2',
        title: 'Editorial Perspective Beta',
        abstract: 'A short editorial commentary.',
        year: 2024,
        doi: '10.1000/beta',
      },
    ],
    decisions,
    exportedAt: '2026-12-11T00:00:00Z',
  };
  return SlrReviewBundleV2Schema.parse({
    ...base,
    bundleSha256: computeReviewBundleSha256(base),
  });
}

describe('Inter-Rater v2.0 Core & Consensus Suite', () => {
  it('computes pure-JS SHA-256 identical to Node crypto and canonicalJsonStringify', () => {
    const sample = { b: 2, a: 1, nested: { z: true, y: undefined, x: 'hi' } };
    const canonical = canonicalJsonStringify(sample);
    expect(canonical).toBe('{"a":1,"b":2,"nested":{"x":"hi","z":true}}');

    const expected = crypto.createHash('sha256').update(canonical, 'utf8').digest('hex');
    expect(sha256Hex(canonical)).toBe(expected);
  });

  it('parses, validates, and round-trips .slr-review v2.0 across Stage 1–4 & rejects tampering', async () => {
    const raw = makeReviewBundle({ stage: 1, reviewerSlotId: 'rev-A' });
    await expect(
      parseSlrReviewV2Bundle({ ...raw, bundleSha256: '0'.repeat(64) })
    ).rejects.toThrow(/SHA-256/i);

    const parsed = await parseSlrReviewV2Bundle(raw);
    expect(parsed.papers).toHaveLength(2);
    expect(parsed.papers[0].DOI).toBe('10.1000/alpha');

    const store = new InMemorySessionStore();
    const sessionRef = await store.createSession('stage1.slr-review', parsed.papers, parsed.metadata);
    await store.updatePaperAppraisal(sessionRef.id, 'p1', {
      Human_Decision: 'Include',
      Human_Rationale: 'Meets IC1',
    });
    await store.updatePaperAppraisal(sessionRef.id, 'p2', {
      Human_Decision: 'Exclude',
      Human_EC_Trigger: 'EC-1',
      Human_Rationale: 'Editorial',
    });

    const sessions = await store.getSessions();
    expect(sessions[0].completedPapers).toBe(2);

    const session = await store.getSession(sessionRef.id);
    const sessionPapers = await store.getPapersForSession(sessionRef.id);
    const exportedJson = await exportSlrReviewV2Bundle(session, sessionPapers, 'rev-A');
    const reParsed = await parseSlrReviewV2Bundle(JSON.parse(exportedJson));
    expect(reParsed.papers[0].Human_Decision).toBe('Include');
    expect(reParsed.papers[1].Human_EC_Trigger).toBe('EC-1');
  });

  it('enforces Stage 3 QA rubric + Stage 4 all-6 codebook field validation & quote grounding', async () => {
    const stage3Bundle = makeReviewBundle({ stage: 3, reviewerSlotId: 'rev-qa' });
    const parsed3 = await parseSlrReviewV2Bundle(stage3Bundle);
    const qaPaper = {
      Paper_ID: 'p1',
      appraisal: {
        Human_Decision: 'Include',
        Human_Rationale: '',
        Human_QA_Scores: {
          'QA-1': { value: 0, evidence: 'No randomization described' },
          'QA-2': { value: 1, evidence: 'Double-blind design' },
        },
      },
    };
    expect(isPaperCompleteV2(qaPaper, parsed3.metadata)).toBe(true);
    const qaSummary = computeQaSummaryV2(
      qaPaper.appraisal.Human_QA_Scores,
      parsed3.metadata.qa_rules,
      parsed3.metadata.qa_thresholds
    );
    expect(qaSummary.fatalFlaw).toBe(true);
    expect(qaSummary.band).toBe('LOW');

    const stage4Bundle = makeReviewBundle({ stage: 4, reviewerSlotId: 'rev-ext' });
    const parsed4 = await parseSlrReviewV2Bundle(stage4Bundle);
    const incomplete4 = {
      Paper_ID: 'p1',
      appraisal: {
        Human_Decision: 'Include',
        Extracted: { study_design: 'RCT' },
        Verified_Quotes: [],
      },
    };
    expect(getPaperValidationIssuesV2(incomplete4, parsed4.metadata).length).toBeGreaterThan(0);

    const complete4 = {
      Paper_ID: 'p1',
      appraisal: {
        Human_Decision: 'Include',
        Extracted: {
          study_design: 'RCT',
          endpoints: ['Mortality', 'QoL'],
          sample_size: { value: 120, unit: 'patients' },
          multicenter: true,
          population_note: 'Adult ICU cohort',
          primary_finding: 'Reduced 30-day mortality by 12%',
        },
        Verified_Quotes: [
          {
            fieldKey: 'primary_finding',
            pageNumber: 4,
            quoteText: '30-day mortality fell by 12% (p=0.01).',
            verified: true,
          },
        ],
      },
    };
    expect(isPaperCompleteV2(complete4, parsed4.metadata)).toBe(true);
  });

  it('computes IRR metrics, detects disagreements, and signs SignedConsensusBundleV2', () => {
    expect(
      computeCohenKappa([
        { referenceDecision: 'INCLUDE', testDecision: 'INCLUDE' },
        { referenceDecision: 'EXCLUDE', testDecision: 'INCLUDE' },
      ])
    ).toBe(0);
    expect(
      computeFleissKappa([
        ['INCLUDE', 'INCLUDE'],
        ['EXCLUDE', 'INCLUDE'],
      ])
    ).toBe(-0.3333);
    expect(
      computeKrippendorffAlphaNominal([
        ['INCLUDE', 'INCLUDE'],
        ['EXCLUDE', 'INCLUDE'],
      ])
    ).toBe(0);

    const makeDec = (revId, decA, decB) => [
      {
        id: `d_${revId}_1`,
        projectId: 'proj-m5',
        paperId: 'p1',
        protocolVersionId: 'prot-v2-1',
        reviewerId: revId,
        track: 'TRACK_A_BLIND',
        stage: 1,
        decision: decA,
        rationale: 'Clear match',
        extracted: {},
        quality: {},
        verifiedQuotes: [],
        provenanceBadge: 'HUMAN_VERIFIED',
        signedAt: '2026-12-11T01:00:00Z',
      },
      {
        id: `d_${revId}_2`,
        projectId: 'proj-m5',
        paperId: 'p2',
        protocolVersionId: 'prot-v2-1',
        reviewerId: revId,
        track: 'TRACK_A_BLIND',
        stage: 1,
        decision: decB,
        rationale: 'Borderline abstract',
        extracted: {},
        quality: {},
        verifiedQuotes: [],
        provenanceBadge: 'HUMAN_VERIFIED',
        signedAt: '2026-12-11T01:00:00Z',
      },
    ];

    const bundleA = makeReviewBundle({
      stage: 1,
      reviewerSlotId: 'rev-A',
      decisions: makeDec('rev-A', 'INCLUDE', 'EXCLUDE'),
    });
    const bundleB = makeReviewBundle({
      stage: 1,
      reviewerSlotId: 'rev-B',
      decisions: makeDec('rev-B', 'INCLUDE', 'INCLUDE'),
    });

    expect(() => validateReviewerBundlesForMerge([bundleA, bundleA])).toThrow(/Duplicate/i);
    const validated = validateReviewerBundlesForMerge([bundleA, bundleB]);
    const workspace = buildConsensusWorkspace(validated);

    expect(workspace.percentAgreement).toBe(0.5);
    expect(workspace.unanimousPaperIds).toEqual(['p1']);
    expect(workspace.disagreementPaperIds).toEqual(['p2']);

    expect(() =>
      buildSignedConsensusBundleV2({
        workspace,
        resolutions: {},
        chairReviewerId: 'chair-1',
      })
    ).toThrow(/Resolve disagreement/i);

    const { bundle } = buildSignedConsensusBundleV2({
      workspace,
      resolutions: {
        p2: {
          decision: 'EXCLUDE',
          rationale: 'Adjudicated as editorial (EC-1)',
          extracted: {},
          quality: {},
          verifiedQuotes: [],
        },
      },
      chairReviewerId: 'chair-1',
      signedAt: '2026-12-11T02:00:00Z',
    });

    expect(SignedConsensusBundleV2Schema.safeParse(bundle).success).toBe(true);
    expect(computeReviewBundleSha256(bundle)).toBe(bundle.bundleSha256);
    expect(bundle.decisions).toHaveLength(2);
  });
});
