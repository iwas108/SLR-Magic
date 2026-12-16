import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { attachManualFullText } from '../use-cases/fulltext-use-cases';
import { createSimpleTestPdf } from './fixtures/m4-pdf-fixtures';
import { executeStage1RunStep } from '../use-cases/run-executor-use-cases';
import { startStage1Run } from '../use-cases/run-use-cases';
import { reviewCodingRecord } from '../use-cases/coding-review-use-cases';
import { amendCodebook, exportCodingWideCsv, exportCodingLongCsv } from '../use-cases/coding-amendment-use-cases';
import { seedBlindCodingSampleHelper } from '@/test-support/seed-coding-sample-helper';
import type { LlmGenerateResponse, LlmProviderPort } from '../ports';
import type { Stage4Payload } from '@/domain/coding/types';
import type { ExclusionCode } from '@/domain/screening/types';

function recordHumanStage2Decision(
  container: AppContainer, projectId: string, recordId: string,
  decision: 'INCLUDE' | 'EXCLUDE', primaryCode: ExclusionCode = 'NONE'
) {
  const nowIso = container.clock.nowIso();
  container.screening.insertHumanDecision(projectId, {
    id: `dec-s1-${recordId}`, projectId, recordId, stage: 'STAGE_1', mode: 'STANDARD',
    sampleId: null, decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [], qaScoresJson: null,
    qaTotal: null, qaBand: null, rationale: 'Stage 1 include', protocolVersionId: null, createdAt: nowIso,
  });
  container.screening.insertHumanDecision(projectId, {
    id: `dec-s2-${recordId}`, projectId, recordId, stage: 'STAGE_2', mode: 'STANDARD',
    sampleId: null, decision, primaryCode,
    allCodes: decision === 'EXCLUDE' ? [primaryCode] : [], qaScoresJson: null,
    qaTotal: null, qaBand: null, rationale: 'Human decision', protocolVersionId: null, createdAt: nowIso,
  });
}

describe('M5.5 Stage 4 worker, truncation, human review, and blind coding check', () => {
  let container: AppContainer;

  beforeEach(async () => {
    container = await createContainer({ dbPath: ':memory:' });
  });

  afterEach(() => {
    container.close();
  });

  it('restricts Stage 4 targets strictly to human-confirmed Stage 2 inclusions', async () => {
    const p = createProject(container, { name: 'Target Scope Project', description: '' });
    if (!p.ok) throw new Error('project failed');
    const seeded = seedProtocolFromDocs(container, p.value.id);
    if (!seeded.ok) throw new Error('seed failed');
    const frozen = freezeProtocol(container, p.value.id, seeded.value.id);
    if (!frozen.ok) throw new Error('freeze failed');

    // Insert 2 records with PDFs
    const r1 = createManualRecord(container, p.value.id, { title: 'Include Paper', authors: 'A', year: '2025', venue: 'V' });
    const r2 = createManualRecord(container, p.value.id, { title: 'Exclude Paper', authors: 'B', year: '2025', venue: 'V' });
    if (!r1.ok || !r2.ok) throw new Error('records failed');

    await attachManualFullText(container, p.value.id, {
      recordId: r1.value.recordId!,
      fileName: 'r1.pdf',
      rawContent: await createSimpleTestPdf('Paper 1', 'Content 1'),
    });
    await attachManualFullText(container, p.value.id, {
      recordId: r2.value.recordId!,
      fileName: 'r2.pdf',
      rawContent: await createSimpleTestPdf('Paper 2', 'Content 2'),
    });

    recordHumanStage2Decision(container, p.value.id, r1.value.recordId!, 'INCLUDE');
    recordHumanStage2Decision(container, p.value.id, r2.value.recordId!, 'EXCLUDE', 'EC-4');

    // Start Stage 4 run
    const runRes = await startStage1Run(container, p.value.id, {
      protocolVersionId: frozen.value.id,
      stage: 'STAGE_4',
      runKind: 'PRODUCTION',
      modelId: 'mock-stage4-v2',
      thinkingLevel: 'HIGH',
      provider: 'MOCK',
      targetScope: 'ALL_UNSCREENED',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 0,
    });
    if (!runRes.ok) throw new Error(`test 1 run failed: ${JSON.stringify(runRes.error)}`);
    expect(runRes.ok).toBe(true);
    expect(runRes.value.totalJobs).toBe(1); // Only r1 is targeted!
  });

  it('handles MAX_TOKENS cut-off without silent retry and routes to human queue', async () => {
    const p = createProject(container, { name: 'Cutoff Project', description: '' });
    if (!p.ok) throw new Error('project failed');
    const seeded = seedProtocolFromDocs(container, p.value.id);
    if (!seeded.ok) throw new Error('seed failed');
    const frozen = freezeProtocol(container, p.value.id, seeded.value.id);
    if (!frozen.ok) throw new Error('freeze failed');

    const r1 = createManualRecord(container, p.value.id, { title: 'Long Paper', authors: 'A', year: '2025', venue: 'V' });
    if (!r1.ok) throw new Error('record failed');
    await attachManualFullText(container, p.value.id, {
      recordId: r1.value.recordId!,
      fileName: 'long.pdf',
      rawContent: await createSimpleTestPdf('Long Paper', 'Truncated content'),
    });
    recordHumanStage2Decision(container, p.value.id, r1.value.recordId!, 'INCLUDE');

    const runRes = await startStage1Run(container, p.value.id, {
      protocolVersionId: frozen.value.id,
      stage: 'STAGE_4',
      runKind: 'PRODUCTION',
      targetScope: 'ALL_UNSCREENED',
      modelId: 'mock-stage4-v2',
      thinkingLevel: 'HIGH',
      provider: 'MOCK',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 0,
    });
    if (!runRes.ok) throw new Error(`test 2 run failed: ${JSON.stringify(runRes.error)}`);
    expect(runRes.ok).toBe(true);

    // Mock provider returning MAX_TOKENS
    const cutoffProvider: LlmProviderPort = {
      generate: async (): Promise<LlmGenerateResponse> => ({
        status: 'completed',
        rawResponseText: '{"fields": {"twin_label": {"codes": ["DT_SELF"]', // cut off mid-json
        inputTokens: 1500,
        outputTokens: 32768,
        thinkingTokens: 4000,
        finishReason: 'MAX_TOKENS',
        durationMs: 1200,
      }),
    };

    const stepRes = await executeStage1RunStep(
      { ...container, llmProvider: cutoffProvider },
      p.value.id,
      runRes.value.id,
      1
    );
    expect(stepRes.ok).toBe(true);

    const codingRec = container.coding.getCurrentByRecordId(p.value.id, r1.value.recordId!);
    expect(codingRec).toBeNull();

    const s4Results = container.screening.listStageResultsByRun(p.value.id, runRes.value.id);
    expect(s4Results[0]?.outcomeStatus).toBe('NOT_ASSESSED');
    expect(s4Results[0]?.errorCode).toBe('OUTPUT_TOKEN_CUTOFF');
    expect(s4Results[0]?.decision).toBeNull();
    expect(s4Results[0]?.needsHuman).toBe(true);
    expect(s4Results[0]?.needsHumanReasons).toContain('OUTPUT_TOKEN_CUTOFF');

    const run = container.screening.findRunById(p.value.id, runRes.value.id);
    expect(run?.completedJobs).toBe(1);
  });

  it('enforces note requirement on changed fields during human review', async () => {
    const p = createProject(container, { name: 'Review Project', description: '' });
    if (!p.ok) throw new Error('project failed');
    const seeded = seedProtocolFromDocs(container, p.value.id);
    if (!seeded.ok) throw new Error('seed failed');
    const frozen = freezeProtocol(container, p.value.id, seeded.value.id);
    if (!frozen.ok) throw new Error('freeze failed');

    const r1 = createManualRecord(container, p.value.id, { title: 'Study', authors: 'A', year: '2025', venue: 'V' });
    if (!r1.ok) throw new Error('record failed');
    await attachManualFullText(container, p.value.id, {
      recordId: r1.value.recordId!,
      fileName: 's.pdf',
      rawContent: await createSimpleTestPdf('Study Title', 'Twin deployed on target device'),
    });
    recordHumanStage2Decision(container, p.value.id, r1.value.recordId!, 'INCLUDE');

    const runRes = await startStage1Run(container, p.value.id, {
      protocolVersionId: frozen.value.id,
      stage: 'STAGE_4',
      runKind: 'PRODUCTION',
      targetScope: 'ALL_UNSCREENED',
      modelId: 'mock-stage4-v2',
      thinkingLevel: 'HIGH',
      provider: 'MOCK',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 0,
    });
    if (!runRes.ok) throw new Error(`test 3 run failed: ${JSON.stringify(runRes.error)}`);
    expect(runRes.ok).toBe(true);
    await executeStage1RunStep(container, p.value.id, runRes.value.id, 1);

    const aiRecord = container.coding.getCurrentByRecordId(p.value.id, r1.value.recordId!)!;
    expect(aiRecord).toBeDefined();

    // 1. Changing a field without a note throws when requireNotesOnChanges is true
    const prevTwin = aiRecord.payload.fields['twin_label'];
    const prevTwinCode = prevTwin && 'codes' in prevTwin ? prevTwin.codes?.[0] : undefined;
    const prevTwinEvidence = prevTwin && 'evidence_ids' in prevTwin ? prevTwin.evidence_ids : [];
    const modifiedPayload: Stage4Payload = {
      ...aiRecord.payload,
      fields: {
        ...aiRecord.payload.fields,
        twin_label: { codes: [prevTwinCode === 'DT_FUNCTIONAL' ? 'DT_SELF' : 'DT_FUNCTIONAL'], evidence_ids: prevTwinEvidence },
      },
    };

    expect(() =>
      reviewCodingRecord(container, {
        projectId: p.value.id,
        recordId: r1.value.recordId!,
        payload: modifiedPayload,
        reviewerId: 'reviewer-alice',
        requireNotesOnChanges: true,
      })
    ).toThrow(/requires an explanatory note/);

    // 2. Providing a note succeeds and sets studyStatus to VERIFIED
    const humanReviewed = reviewCodingRecord(container, {
      projectId: p.value.id,
      recordId: r1.value.recordId!,
      payload: modifiedPayload,
      reviewerId: 'reviewer-alice',
      notes: { twin_label: 'Paper focuses on functional twin capabilities' },
      studyStatus: 'VERIFIED',
      requireNotesOnChanges: true,
    });

    expect(humanReviewed.coderType).toBe('HUMAN');
    expect(humanReviewed.studyStatus).toBe('VERIFIED');
    expect(humanReviewed.supersededBy).toBeNull();
  });

  it(
    'runs blind coding sample of 10 studies and exports agreement metrics',
    { timeout: 90000 },
    async () => {
    const p = createProject(container, { name: 'Blind Coding Project', description: '' });
    if (!p.ok) throw new Error('project failed');
    const seeded = seedProtocolFromDocs(container, p.value.id);
    if (!seeded.ok) throw new Error('seed failed');
    const frozen = freezeProtocol(container, p.value.id, seeded.value.id);
    if (!frozen.ok) throw new Error('freeze failed');

    // Create 10 included studies
    for (let i = 1; i <= 10; i++) {
      const rec = createManualRecord(container, p.value.id, {
        title: `Included Paper ${i}`,
        authors: `Author ${i}`,
        year: '2025',
        venue: 'IEEE Trans',
      });
      if (!rec.ok) throw new Error('rec failed');
      await attachManualFullText(container, p.value.id, {
        recordId: rec.value.recordId!,
        fileName: `p${i}.pdf`,
        rawContent: await createSimpleTestPdf(`Paper ${i}`, `Content for study ${i}`),
      });
      recordHumanStage2Decision(container, p.value.id, rec.value.recordId!, 'INCLUDE');
    }

    const seedRes = await seedBlindCodingSampleHelper(container, p.value.id, {
      targetSize: 10,
      seed: 'm5-5-test-seed',
    });
    expect(seedRes.ok).toBe(true);

    const wideCsv = exportCodingWideCsv(container, p.value.id);
    expect(wideCsv).toContain('paper_id,bibtex_key,coder_type,codebook_version');
    expect(wideCsv).toContain('status_LATENCY');

    const longCsv = exportCodingLongCsv(container, p.value.id);
    expect(longCsv).toContain('paper_id,bibtex_key,field_id');
  });

  it('creates an amended draft protocol version when amending codebook', () => {
    const p = createProject(container, { name: 'Amendment Project', description: '' });
    if (!p.ok) throw new Error('project failed');
    const seeded = seedProtocolFromDocs(container, p.value.id);
    if (!seeded.ok) throw new Error('seed failed');
    const frozen = freezeProtocol(container, p.value.id, seeded.value.id);
    if (!frozen.ok) throw new Error('freeze failed');

    const amendRes = amendCodebook(container, {
      projectId: p.value.id,
      fromProtocolVersion: frozen.value.semver,
      toProtocolVersion: '1.1.0-draft',
      fieldId: 'domain',
      fromCode: 'OTHER',
      newCode: 'HYDROPONICS',
      newLabel: 'Hydroponics & Aquaponics',
      rationale: 'Multiple CEA studies use closed-loop hydroponics',
    });

    expect(amendRes.amendment.newCode).toBe('HYDROPONICS');
    const protocols = container.protocols.listByProject(p.value.id);
    expect(protocols.some((pr) => pr.status === 'DRAFT' && pr.codebook.fields.some((f) => f.codes?.some((c) => c.code === 'HYDROPONICS')))).toBe(true);
  });
});
