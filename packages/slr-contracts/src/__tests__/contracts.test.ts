import { describe, expect, it } from 'vitest';
import {
  CodebookDefinitionSchema,
  LlmCallTelemetrySchema,
  LlmImageAttachmentSchema,
  ModelProfileSchema,
  PDFISH_MAX_FILE_SIZE_MB,
  PdfishConfigSchema,
  PortablePaperRecordV2Schema,
  ProvenanceBadgeSchema,
  SignedConsensusBundleV2Schema,
  SlrReviewBundleV2Schema,
  SlrViewerSnapshotV2Schema,
  TrackBVerificationModeSchema,
  isPdfHeaderValid,
} from '../index';

describe('@slr-magic/contracts v2.0', () => {
  it('defaults PDFish connector to disabled and enforces 250 MB cap', () => {
    const def = PdfishConfigSchema.parse({});
    expect(def.enabled).toBe(false);
    expect(def.maxFileSizeMb).toBe(50);

    const tooLarge = PdfishConfigSchema.safeParse({
      enabled: true,
      baseUrl: 'http://127.0.0.1:4100',
      maxFileSizeMb: PDFISH_MAX_FILE_SIZE_MB + 1,
    });
    expect(tooLarge.success).toBe(false);
  });

  it('validates %PDF- header bytes', () => {
    expect(isPdfHeaderValid(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]))).toBe(true);
    expect(isPdfHeaderValid(new Uint8Array([0x3c, 0x68, 0x74, 0x6d, 0x6c]))).toBe(false);
  });

  it('rejects v1 schema versions and invalid provenance badges', () => {
    expect(ProvenanceBadgeSchema.safeParse('AI_AUTO').success).toBe(false);

    const codebook = CodebookDefinitionSchema.parse({
      version: '2.0.0',
      fields: [
        {
          key: 'study_design',
          label: 'Study Design',
          description: 'Empirical study methodology',
          type: 'enum',
          enumValues: ['Case Study', 'Experiment', 'Survey'],
        },
      ],
    });
    expect(codebook.fields).toHaveLength(1);

    const badSnapshot = SlrViewerSnapshotV2Schema.safeParse({
      schemaVersion: '1.3.0',
      format: 'slr-viewer',
    });
    expect(badSnapshot.success).toBe(false);
  });

  it('validates ModelProfile, LlmCallTelemetry, and LlmImageAttachment schemas', () => {
    const profile = ModelProfileSchema.parse({
      id: 'qwen-local',
      label: 'Qwen 2.5 32B (Ollama)',
      provider: 'OLLAMA',
      localFlavor: 'ollama',
      baseUrl: 'http://127.0.0.1:11434',
      modelId: 'qwen2.5:32b',
      peerClass: 'local-30b',
    });
    expect(profile.temperature).toBe(0);
    expect(profile.contextWindowTokens).toBe(8192);

    const tel = LlmCallTelemetrySchema.parse({
      inputTokens: 1200,
      outputTokens: 300,
      thinkingTokens: 50,
      durationMs: 1500,
      tokensPerSecond: 233.33,
      costUsd: 0,
      isLocal: true,
    });
    expect(tel.contextTier).toBe('FULL_TEXT');

    const img = LlmImageAttachmentSchema.parse({
      pageNumber: 2,
      mimeType: 'image/jpeg',
      base64Data: 'AAAA',
      width: 1280,
      height: 853,
    });
    expect(img.width).toBe(1280);
  });

  it('validates TrackBVerificationMode, SlrReviewBundleV2, and SignedConsensusBundleV2', () => {
    expect(TrackBVerificationModeSchema.parse('RAPID_PROOF_VERIFY')).toBe('RAPID_PROOF_VERIFY');
    expect(TrackBVerificationModeSchema.parse('SUPERVISED_SAMPLE_SIGN_OFF')).toBe('SUPERVISED_SAMPLE_SIGN_OFF');

    const review = SlrReviewBundleV2Schema.parse({
      schemaVersion: '2.0.0',
      format: 'slr-review',
      projectId: 'proj-1',
      stage: 2,
      reviewerSlotId: 'rev-a',
      protocol: {
        id: 'prot-1',
        projectId: 'proj-1',
        version: '1.0.0',
        status: 'FROZEN',
        domainContext: 'edge_dt',
        researchQuestions: [{ id: 'RQ1', question: 'Q?' }],
        inclusionCriteria: [{ id: 'IC1', text: 'Include' }],
        exclusionCriteria: [{ id: 'EC1', text: 'Exclude' }],
        codebook: {
          version: '2.0.0',
          fields: [{ key: 'domain', label: 'Domain', description: 'D', type: 'string' }],
        },
      },
      blindedRecords: [{ paperId: 'p1', title: 'Paper 1', year: 2025, doi: '10.1/a' }],
      bundleSha256: 'a'.repeat(64),
      exportedAt: '2026-12-10T00:00:00Z',
    });
    expect(review.stage).toBe(2);

    const reviewWithQa = SlrReviewBundleV2Schema.parse({
      ...review,
      stage: 3,
      protocol: {
        ...review.protocol,
        qaRubric: [
          { code: 'QA-1', title: 'Study Design', rubric: '1.0 explicit; 0.5 partial; 0.0 missing', fatal: true },
        ],
        qaThresholds: { highMin: 6.0, moderateMin: 4.0 },
      },
    });
    expect(reviewWithQa.protocol.qaRubric).toHaveLength(1);
    expect(reviewWithQa.protocol.qaThresholds?.highMin).toBe(6.0);

    const consensus = SignedConsensusBundleV2Schema.parse({
      schemaVersion: '2.0.0',
      format: 'slr-review-consensus',
      projectId: 'proj-1',
      protocolVersionId: 'prot-1',
      stage: 2,
      reviewerIds: ['rev-a', 'rev-b'],
      decisions: [],
      bundleSha256: 'b'.repeat(64),
      signedAt: '2026-12-10T00:00:00Z',
    });
    expect(consensus.reviewerIds).toHaveLength(2);

    const recWithoutQuotes = PortablePaperRecordV2Schema.parse({
      id: 'p1',
      canonicalDoi: null,
      title: 'Minimal Paper',
      authors: ['Doe, J.'],
      year: 2025,
      venue: 'Test Conf',
      provenanceBadge: 'HUMAN_VERIFIED',
      finalDecision: 'INCLUDE',
      finalStage: 4,
    });
    expect(recWithoutQuotes.verifiedQuotes).toBeUndefined();

    const recWithQuotes = PortablePaperRecordV2Schema.parse({
      ...recWithoutQuotes,
      rationale: 'Meets inclusion criteria.',
      verifiedQuotes: [
        { fieldKey: 'study_design', pageNumber: 2, quoteText: 'Randomized trial across 3 sites.', verified: true },
      ],
    });
    expect(recWithQuotes.verifiedQuotes).toHaveLength(1);
    expect(recWithQuotes.rationale).toBe('Meets inclusion criteria.');

    const snapWithWorkbench = SlrViewerSnapshotV2Schema.parse({
      schemaVersion: '2.0.0',
      format: 'slr-viewer',
      projectId: 'proj-1',
      projectTitle: 'Unified Snapshot',
      domainContext: 'general',
      protocol: review.protocol,
      provenanceSummary: { totalIncluded: 1, humanVerifiedCount: 1, humanSupervisedUnanimousCount: 0, pendingCount: 0 },
      prismaCounts: { studiesIncludedInReview: 1 },
      records: [recWithQuotes],
      dataBlockSha256: 'c'.repeat(64),
      workbench: {
        schemaVersion: 'slr-workbench-archive/2.0',
        meta: {
          projectName: 'Unified Snapshot',
          protocolSemver: '1.0.0',
          codebookVersion: '1.0.0',
          variant: 'full',
          exportedAt: '2026-12-14T00:00:00Z',
          dataBlockSha256: 'c'.repeat(64),
          withheldRecordCount: 0,
          includeHumanNotes: true,
          recordCount: 1,
          studyCount: 1,
        },
        project: { id: 'proj-1', name: 'Unified Snapshot' },
        protocols: { versions: [] },
        prisma: { metrics: {}, svg: '<svg/>' },
        journey: {},
        twinAnatomy: {},
        records: {},
        review: {},
        validation: {},
        coding: {},
        reportExports: {},
        runs: [],
      },
      exportedAt: '2026-12-14T00:00:00Z',
    });
    expect(snapWithWorkbench.workbench?.schemaVersion).toBe('slr-workbench-archive/2.0');
  });
});
