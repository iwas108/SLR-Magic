import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { PostValidationActionSchema } from '@/api/validation-schemas';
import { resolveTrackAPaperIds } from '@/api/v2-hitl-track-a-export';
import { computeTrackAInterRaterAgreement, exportBlindedReviewBundleV2 } from '@/application/use-cases/hitl-track-a-use-cases';
import { revealProposalsAfterCalibration, signOffSupervisedUnanimousTrackB } from '@/application/use-cases/hitl-track-b-use-cases';
import { createManualRecord } from '@/application/use-cases/manual-and-v1-import-use-cases';
import { createOrUpdateStage3_4PilotSample } from '@/application/use-cases/pilot-sample-use-cases';
import { createProject } from '@/application/use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs, updateProtocolDraft } from '@/application/use-cases/protocol-use-cases';
import { computeStage3PilotAgreement } from '@/application/use-cases/stage3-agreement-use-cases';
import { drawAuditSample, promoteAuditIncludeToHumanOverride, submitSampleBlindDecision } from '@/application/use-cases/validation-actions-use-cases';
import { getValidationWorkbench } from '@/application/use-cases/validation-use-cases';
import { computeLinearWeightedKappa, computeStage3ItemAgreement } from '@/domain/screening/stage3-agreement';
import type { RunRecord, Stage1Payload, Stage3Payload } from '@/domain/screening/types';
import { createContainer, type AppContainer } from '@/infra/container';

function makeTempDirs() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-stage8-test-'));
  return { dir, dbPath: path.join(dir, 'slr.db'), backupDir: path.join(dir, 'backups') };
}

function addRunAndResult(
  container: AppContainer,
  projectId: string,
  pvId: string,
  runId: string,
  recordId: string,
  stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3',
  decision: 'INCLUDE' | 'EXCLUDE',
  createdAt: string,
): void {
  const run: RunRecord = {
    id: runId, projectId, protocolVersionId: pvId, stage, runKind: stage === 'STAGE_3' ? 'PILOT' : 'PRODUCTION',
    provider: 'MOCK', modelId: 'mock-model', thinkingLevel: 'MINIMAL', temperature: null, serviceTier: null,
    maxOutputTokens: null, concurrency: 1, minDelayMs: 0, budgetCapUsd: 10, spentUsd: 0, status: 'COMPLETED',
    totalJobs: 1, completedJobs: 1, failedJobs: 0, promptSha256: 'p', schemaSha256: 's', modelDataSha256: null,
    pdfTokensPerPage: null, startedAt: null, finishedAt: null, createdAt,
  };
  container.screening.insertRunWithJobs(projectId, run, [{
    id: `j_${runId}`, projectId, runId, recordId, status: 'SUCCEEDED', attempts: 1,
    lastError: null, claimedBy: 'w', claimedAt: createdAt, createdAt, updatedAt: createdAt,
  }]);
  const callId = `c_${runId}`;
  container.screening.insertLlmCall(projectId, {
    id: callId, projectId, runId, jobId: `j_${runId}`, recordId, provider: 'MOCK', attemptNumber: 1,
    modelId: 'mock-model', thinkingLevel: 'MINIMAL', status: 'completed', errorCode: null, errorMessage: null,
    interactionId: null, serviceTier: null, temperature: null, maxOutputTokens: null, inputMethod: 'text_only',
    pdfSha256: null, fileUri: null, requestHash: 'h', rawResponseText: '{}', rawRequestJson: '{}',
    inputTokens: 10, outputTokens: 10, thinkingTokens: 0, cachedTokens: 0, usageJson: '{}', costUsd: 0,
    warning: null, durationMs: 1, sdkVersion: null, createdAt,
  });
  const payload: Stage1Payload | Stage3Payload = stage === 'STAGE_3'
    ? { items: { MMAT1: { score: '1.0', reasoning: 'ok', quotes: [] } } }
    : { criteria: { EC1: { reasoning: 'r', status: decision === 'EXCLUDE' ? 'VIOLATED' : 'NOT_VIOLATED', quote: 'q' } }, twin_label: 'DT_SELF', abstract_missing: false, confidence: 'HIGH' };
  container.screening.insertStageResult(projectId, {
    id: `sr_${runId}`, projectId, runId, llmCallId: callId, recordId, stage,
    decision, primaryCode: decision === 'EXCLUDE' ? 'EX-POP' : 'NONE',
    allCodes: decision === 'EXCLUDE' ? ['EX-POP'] : [], qaTotal: stage === 'STAGE_3' ? 1 : null,
    qaBand: stage === 'STAGE_3' ? 'HIGH' : null, needsHuman: false, needsHumanReasons: [], quoteChecks: [],
    payload, derived: { decision, primaryCode: 'NONE', allCodes: [], needsHuman: false, needsHumanReasons: [], quoteChecks: [] },
    createdAt,
  });
}

describe('Stage 8 Validation & Track A/B hardening', () => {
  const tempDirs: string[] = [];
  afterEach(() => {
    for (const d of tempDirs.splice(0)) {
      try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* ignore */ }
    }
  });

  it('handles custom criteria in blind decisions, stage2Exclusions count, HITL FN mirror, and latest Stage 2 pilot decision', async () => {
    const dirs = makeTempDirs();
    tempDirs.push(dirs.dir);
    const container = await createContainer({ dbPath: dirs.dbPath, backupDir: dirs.backupDir });
    const proj = createProject(container, { name: 'Validation Custom', description: 'test' });
    if (!proj.ok) throw new Error('proj');
    const seeded = seedProtocolFromDocs(container, proj.value.id);
    if (!seeded.ok) throw new Error('seed');
    const pv = updateProtocolDraft(container, proj.value.id, seeded.value.id, {
      criteria: [
        { code: 'EX-POP', title: 'Wrong population', stage: 'STAGE_1_TA', excludeIf: 'Not target' },
        { code: 'EX-FT', title: 'Wrong FT', stage: 'STAGE_2_FT', excludeIf: 'No data' },
      ],
    });
    if (!pv.ok) throw new Error(pv.error);
    freezeProtocol(container, proj.value.id, pv.value.id);

    expect(PostValidationActionSchema.safeParse({
      action: 'submit_blind_decision', sampleId: 's1', recordId: 'r1', decision: 'EXCLUDE', exclusionCodes: ['EX-POP'],
    }).success).toBe(true);

    const r1 = createManualRecord(container, proj.value.id, { title: 'Paper One', authors: 'A', year: '2025' });
    const r2 = createManualRecord(container, proj.value.id, { title: 'Paper Two', authors: 'B', year: '2025' });
    if (!r1.ok || !r2.ok || !r1.value.recordId || !r2.value.recordId) throw new Error('rec');
    const id1 = r1.value.recordId;
    const id2 = r2.value.recordId;

    addRunAndResult(container, proj.value.id, pv.value.id, 'run_s1', id1, 'STAGE_1', 'EXCLUDE', '2026-01-01T00:00:00Z');
    addRunAndResult(container, proj.value.id, pv.value.id, 'run_s2', id2, 'STAGE_2', 'EXCLUDE', '2026-01-01T01:00:00Z');

    const wb = getValidationWorkbench(container, proj.value.id);
    if (!wb.ok) throw new Error(wb.error);
    expect(wb.value.populationCounts.stage2Exclusions).toBe(1);

    const drawn = drawAuditSample(container, { projectId: proj.value.id, sampleType: 'STAGE1_EXCLUSION_AUDIT', targetSize: 1, seed: 's1' });
    if (!drawn.ok) throw new Error(drawn.error);
    const blindRes = submitSampleBlindDecision(container, {
      projectId: proj.value.id, sampleId: drawn.value.sample.id, recordId: id1,
      decision: 'EXCLUDE', exclusionCodes: ['EX-POP'], rationale: 'Custom code accepted',
    });
    expect(blindRes.ok).toBe(true);

    const promoted = promoteAuditIncludeToHumanOverride(container, {
      projectId: proj.value.id, recordId: id1, sampleId: drawn.value.sample.id, stage: 'STAGE_1',
    });
    expect(promoted.ok).toBe(true);
    expect(container.hitlDecisions.listByProtocolStage(proj.value.id, pv.value.id, 1)).toHaveLength(1);

    container.screening.insertHumanDecision(proj.value.id, {
      id: 'hd_inc', projectId: proj.value.id, recordId: id2, stage: 'STAGE_2', mode: 'STANDARD',
      sampleId: null, decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [], qaScoresJson: null,
      qaTotal: null, qaBand: null, rationale: 'inc', protocolVersionId: pv.value.id, createdAt: '2026-01-02T00:00:00Z',
    });
    container.screening.insertHumanDecision(proj.value.id, {
      id: 'hd_exc', projectId: proj.value.id, recordId: id2, stage: 'STAGE_2', mode: 'STANDARD',
      sampleId: null, decision: 'EXCLUDE', primaryCode: 'EX-FT', allCodes: ['EX-FT'], qaScoresJson: null,
      qaTotal: null, qaBand: null, rationale: 'later exclude', protocolVersionId: pv.value.id, createdAt: '2026-01-03T00:00:00Z',
    });
    const pilotRes = createOrUpdateStage3_4PilotSample(container, proj.value.id, { targetSize: 1 });
    expect(pilotRes.ok).toBe(false);
  });

  it('computes dynamic Stage 3 weighted kappa and enforces Track A stage + canonical filter + Track B scope', async () => {
    const kappa = computeLinearWeightedKappa([
      { scoreA: 0, scoreB: 0 },
      { scoreA: 2, scoreB: 2 },
      { scoreA: 1, scoreB: 2 },
    ], [0, 1, 2]);
    expect(kappa.kappa).toBeTypeOf('number');
    expect(computeStage3ItemAgreement([{ recordId: 'r1', humanScores: { MMAT1: 2 }, modelScores: { MMAT1: 2 } }], ['MMAT1'], { MMAT1: [0, 1, 2] })[0]!.item).toBe('MMAT1');

    const dirs = makeTempDirs();
    tempDirs.push(dirs.dir);
    const container = await createContainer({ dbPath: dirs.dbPath, backupDir: dirs.backupDir });
    const proj = createProject(container, { name: 'Track A/B Scope', description: 'test' });
    if (!proj.ok) throw new Error('proj');
    const seeded = seedProtocolFromDocs(container, proj.value.id);
    if (!seeded.ok) throw new Error('seed');
    const pvId = seeded.value.id;
    freezeProtocol(container, proj.value.id, pvId);

    const rec1 = createManualRecord(container, proj.value.id, { title: 'Canon', authors: 'A', year: '2025' });
    const rec2 = createManualRecord(container, proj.value.id, { title: 'Dup', authors: 'A', year: '2025' });
    if (!rec1.ok || !rec2.ok || !rec1.value.recordId || !rec2.value.recordId) throw new Error('rec');
    container.dbHandle.sqlite
      .prepare('UPDATE records SET canonical_into_id = ? WHERE id = ?')
      .run(rec1.value.recordId, rec2.value.recordId);
    expect(resolveTrackAPaperIds(container, proj.value.id, {})).toEqual([rec1.value.recordId]);

    const b1 = exportBlindedReviewBundleV2(container, { projectId: proj.value.id, protocolVersionId: pvId, stage: 1, reviewerSlotId: 'rev-a', paperIds: [rec1.value.recordId] });
    const b2 = exportBlindedReviewBundleV2(container, { projectId: proj.value.id, protocolVersionId: pvId, stage: 1, reviewerSlotId: 'rev-b', paperIds: [rec1.value.recordId] });
    if (!b1.ok || !b2.ok) throw new Error('bundle');
    const irrMismatch = computeTrackAInterRaterAgreement(container, { projectId: proj.value.id, protocolVersionId: pvId, stage: 2, reviewerBundles: [b1.value, b2.value] });
    expect(irrMismatch.ok).toBe(false);

    container.llmProposals.insertProposal(proj.value.id, {
      id: 'prop_1', projectId: proj.value.id, paperId: rec1.value.recordId, protocolVersionId: pvId, stage: 1,
      runGroupId: 'rg_1', modelProfileId: 'm1', decision: 'INCLUDE', rationale: 'r',
      extracted: {}, quality: {}, quoteSpans: [], groundingStatus: 'VERIFIED', schemaValid: true,
      authority: 'PROPOSAL', tokenUsageJson: '{}', costUsd: 0, createdAt: '2026-01-01T00:00:00Z',
    });
    container.hitlDecisions.insertDecision(proj.value.id, {
      id: 'cal_1', projectId: proj.value.id, paperId: rec1.value.recordId, protocolVersionId: pvId,
      reviewerId: 'lead', track: 'TRACK_B_CALIBRATION', stage: 2, decision: 'INCLUDE', rationale: 'cal',
      extracted: {}, quality: {}, verifiedQuotes: [], provenanceBadge: 'HUMAN_VERIFIED', signedAt: '2026-01-01T00:00:00Z',
    });
    const revErr = revealProposalsAfterCalibration(container, {
      projectId: proj.value.id, protocolVersionId: pvId, stage: 2, runGroupId: 'rg_1', reviewerId: 'lead', calibrationPaperIds: [rec1.value.recordId],
    });
    expect(revErr.ok).toBe(false);

    const signErr = signOffSupervisedUnanimousTrackB(container, {
      projectId: proj.value.id, protocolVersionId: pvId, stage: 2, runGroupId: 'rg_1',
      mode: 'SUPERVISED_SAMPLE_SIGN_OFF', auditedSampleIds: [rec1.value.recordId], reviewerId: 'lead',
      signOffNote: 'ok', cohortPaperIds: [rec1.value.recordId],
    });
    expect(signErr.ok).toBe(false);

    expect(computeStage3PilotAgreement(container, proj.value.id).ok).toBe(false);
  });
});
