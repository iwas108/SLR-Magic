import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ModelProfile } from '@slr-magic/contracts';
import { runInterModelMatrixBench } from '@/application/use-cases/consistency-bench-use-cases';
import { harvestEdgeCasesFromProject, runTrapFinderOnProject } from '@/application/use-cases/edge-case-use-cases';
import { createGroundTruthDataset } from '@/application/use-cases/ground-truth-use-cases';
import { createManualRecord } from '@/application/use-cases/manual-and-v1-import-use-cases';
import { upsertModelProfile } from '@/application/use-cases/model-profiles-use-cases';
import { createProject } from '@/application/use-cases/project-use-cases';
import { createAmendedProtocolDraft, freezeProtocol, seedProtocolFromDocs } from '@/application/use-cases/protocol-use-cases';
import { drawRollingQcBatch, promoteRollingQcFalseNegative, recordRollingQcReview } from '@/application/use-cases/rolling-qc-use-cases';
import type { RunRecord, Stage1Payload } from '@/domain/screening/types';
import { ok } from '@/domain/shared/result';
import { createContainer } from '@/infra/container';

function makeTempDirs() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-stage9-test-'));
  return { dir, dbPath: path.join(dir, 'slr.db'), backupDir: path.join(dir, 'backups') };
}

function mkProfile(id: string, label: string): ModelProfile {
  return {
    id, label, provider: 'OLLAMA', baseUrl: 'http://127.0.0.1:11434', modelId: `qwen:${id}`, peerClass: 'LOCAL_OPEN_7B_32B',
    contextWindowTokens: 32768, maxOutputTokens: 2048, temperature: 0, supportsVision: false,
  } as unknown as ModelProfile;
}

describe('Stage 9 Consistency & QC hardening', () => {
  const tempDirs: string[] = [];
  afterEach(() => {
    for (const d of tempDirs.splice(0)) {
      try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* ignore */ }
    }
  });

  it('prefers FROZEN protocol, hydrates [Page N] full text for Stage 2, sets UNVERIFIED groundingStatus, and persists model_consistency_runs', async () => {
    const dirs = makeTempDirs();
    tempDirs.push(dirs.dir);
    const container = await createContainer({ dbPath: dirs.dbPath, backupDir: dirs.backupDir });
    const proj = createProject(container, { name: 'Stage 9 Bench', description: 'test' });
    if (!proj.ok) throw new Error('proj');
    const seeded = seedProtocolFromDocs(container, proj.value.id);
    if (!seeded.ok) throw new Error('seed');
    freezeProtocol(container, proj.value.id, seeded.value.id);
    const draftRes = createAmendedProtocolDraft(container, proj.value.id, seeded.value.id, { bumpKind: 'minor', changeNote: 'draft' });
    if (!draftRes.ok) throw new Error('draft');

    upsertModelProfile(container, mkProfile('m1', 'Model A'));
    upsertModelProfile(container, mkProfile('m2', 'Model B'));

    const rec = createManualRecord(container, proj.value.id, { title: 'Full Text Paper', authors: 'A', year: '2025' });
    if (!rec.ok || !rec.value.recordId) throw new Error('rec');
    const recId = rec.value.recordId;
    container.fulltexts.insertFileWithTextsAndEvent(
      proj.value.id,
      {
        id: 'ft_1', projectId: proj.value.id, recordId: recId, relativePath: 'p.pdf', fileName: 'p.pdf',
        fileSha256: 'abc', sizeBytes: 100, pageCount: 1, matchedBy: 'MANUAL', createdAt: '2026-01-01T00:00:00Z',
      },
      [{
        id: 'pt_1', projectId: proj.value.id, fileId: 'ft_1', extractorVersion: 3, pageNumber: 4,
        textRaw: 'VERIFIED_HYDRATED_PAGE_TEXT', textNorm: 'verified_hydrated_page_text', createdAt: '2026-01-01T00:00:00Z',
      }],
      {
        id: 'ev_1', projectId: proj.value.id, recordId: recId, status: 'RETRIEVED', source: 'MANUAL',
        notRetrievedReason: null, fileId: 'ft_1', detailJson: '{}', createdAt: '2026-01-01T00:00:00Z',
      },
    );

    const ds = createGroundTruthDataset(container, proj.value.id, {
      name: 'GT S2', stage: 'STAGE_2', source: 'MANUAL',
      items: [{ id: 'gt_item_1', recordId: recId, title: 'Full Text Paper', abstract: 'abs only', expectedDecision: 'INCLUDE', rationale: 'r' }],
    });
    if (!ds.ok) throw new Error('ds');

    const capturedPrompts: string[] = [];
    const res = await runInterModelMatrixBench(
      {
        ...container,
        modelRunner: {
          generateWithProfile: async (req) => {
            capturedPrompts.push(req.userPrompt);
            return {
              ok: true, status: 'ok', provider: req.profile.provider, modelId: req.profile.modelId,
              responseText: JSON.stringify({ decision: 'INCLUDE', rationale: 'ok' }), reasoningTrace: '',
              inputTokens: 10, outputTokens: 10, thinkingTokens: 0, cachedTokens: 0, costUsd: 0, durationMs: 5,
            } as unknown as Awaited<ReturnType<NonNullable<Parameters<typeof runInterModelMatrixBench>[0]['modelRunner']>['generateWithProfile']>>;
          },
        },
      },
      proj.value.id,
      { name: 'Inter Run', stage: 'STAGE_2', sourceKind: 'GROUND_TRUTH', datasetId: ds.value.id, modelProfileIds: ['m1', 'm2'] },
    );
    expect(res.ok).toBe(true);
    expect(capturedPrompts[0]).toContain('[Page 4]');
    expect(capturedPrompts[0]).toContain('VERIFIED_HYDRATED_PAGE_TEXT');

    if (!res.ok) throw new Error('bench');
    const props = container.llmProposals.listByRunGroup(proj.value.id, res.value.id);
    expect(props).toHaveLength(2);
    expect(props[0]!.paperId).toBe(recId);
    expect(props[0]!.groundingStatus).toBe('UNVERIFIED');

    const runs = container.modelConsistencyRuns.listByProtocolStage(proj.value.id, seeded.value.id, 2);
    expect(runs).toHaveLength(1);
    expect(runs[0]!.runGroupId).toBe(res.value.id);
  });

  it('harvests latest STANDARD decisions only, excludes merged dupes + chunks >64 embeddings in Trap Finder, and gates Rolling QC drift + promotes FN', async () => {
    const dirs = makeTempDirs();
    tempDirs.push(dirs.dir);
    const container = await createContainer({ dbPath: dirs.dbPath, backupDir: dirs.backupDir });
    const proj = createProject(container, { name: 'QC & Traps', description: 'test' });
    if (!proj.ok) throw new Error('proj');
    const seeded = seedProtocolFromDocs(container, proj.value.id);
    if (!seeded.ok) throw new Error('seed');
    const pvId = seeded.value.id;
    freezeProtocol(container, proj.value.id, pvId);

    const recIds: string[] = [];
    for (let i = 0; i < 66; i++) {
      const r = createManualRecord(container, proj.value.id, { title: `Study ${i}`, authors: 'A', year: '2025' });
      if (!r.ok || !r.value.recordId) throw new Error('rec');
      recIds.push(r.value.recordId);
    }
    const canonId = recIds[0]!;
    const dupId = recIds[1]!;
    container.dbHandle.sqlite.prepare('UPDATE records SET canonical_into_id = ? WHERE id = ?').run(canonId, dupId);

    const run: RunRecord = {
      id: 'run_s1', projectId: proj.value.id, protocolVersionId: pvId, stage: 'STAGE_1', runKind: 'PRODUCTION',
      provider: 'MOCK', modelId: 'mock', thinkingLevel: 'MINIMAL', temperature: null, serviceTier: null, maxOutputTokens: null,
      concurrency: 1, minDelayMs: 0, budgetCapUsd: 10, spentUsd: 0, status: 'COMPLETED', totalJobs: 2, completedJobs: 2, failedJobs: 0,
      promptSha256: 'p', schemaSha256: 's', modelDataSha256: null, pdfTokensPerPage: null, startedAt: null, finishedAt: null, createdAt: '2026-01-01T00:00:00Z',
    };
    container.screening.insertRunWithJobs(proj.value.id, run, [canonId, dupId].map((rid) => ({
      id: `j_${rid}`, projectId: proj.value.id, runId: 'run_s1', recordId: rid, status: 'SUCCEEDED' as const,
      attempts: 1, lastError: null, claimedBy: 'w', claimedAt: '2026-01-01T00:00:00Z', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
    })));
    const payload: Stage1Payload = { criteria: { EC1: { reasoning: 'r', status: 'VIOLATED', quote: 'q' } }, twin_label: 'DT_SELF', abstract_missing: false, confidence: 'HIGH' };
    for (const rid of [canonId, dupId]) {
      const callId = `c_${rid}`;
      container.screening.insertLlmCall(proj.value.id, {
        id: callId, projectId: proj.value.id, runId: 'run_s1', jobId: `j_${rid}`, recordId: rid, provider: 'MOCK',
        attemptNumber: 1, modelId: 'mock', thinkingLevel: 'MINIMAL', status: 'completed', errorCode: null, errorMessage: null,
        interactionId: null, serviceTier: null, temperature: null, maxOutputTokens: null, inputMethod: 'text_only',
        pdfSha256: null, fileUri: null, requestHash: 'h', rawResponseText: '{}', rawRequestJson: '{}',
        inputTokens: 1, outputTokens: 1, thinkingTokens: 0, cachedTokens: 0, usageJson: '{}', costUsd: 0, warning: null, durationMs: 1, sdkVersion: null, createdAt: '2026-01-01T00:00:00Z',
      });
      container.screening.insertStageResult(proj.value.id, {
        id: `sr_${rid}`, projectId: proj.value.id, runId: 'run_s1', llmCallId: callId, recordId: rid, stage: 'STAGE_1',
        decision: 'EXCLUDE', primaryCode: 'EC-1', allCodes: ['EC-1'], qaTotal: null, qaBand: null, needsHuman: false, needsHumanReasons: [],
        quoteChecks: [], payload, derived: { decision: 'EXCLUDE', primaryCode: 'EC-1', allCodes: ['EC-1'], needsHuman: false, needsHumanReasons: [], quoteChecks: [] }, createdAt: '2026-01-01T00:00:00Z',
      });
    }

    container.screening.insertHumanDecision(proj.value.id, {
      id: 'hd_old', projectId: proj.value.id, recordId: canonId, stage: 'STAGE_1', mode: 'STANDARD', sampleId: null,
      decision: 'INCLUDE', primaryCode: null, allCodes: [], qaScoresJson: null, qaTotal: null, qaBand: null, rationale: 'old', protocolVersionId: pvId, createdAt: '2026-01-01T01:00:00Z',
    });
    container.screening.insertHumanDecision(proj.value.id, {
      id: 'hd_new', projectId: proj.value.id, recordId: canonId, stage: 'STAGE_1', mode: 'STANDARD', sampleId: null,
      decision: 'EXCLUDE', primaryCode: 'EC-1', allCodes: ['EC-1'], qaScoresJson: null, qaTotal: null, qaBand: null, rationale: 'new agrees', protocolVersionId: pvId, createdAt: '2026-01-02T01:00:00Z',
    });
    const harvested = harvestEdgeCasesFromProject(container, proj.value.id, { stage: 'STAGE_1' });
    expect(harvested.ok && harvested.value.breakdown.humanAi).toBe(0);

    upsertModelProfile(container, mkProfile('emb_1', 'Embed Model'));
    const ds = createGroundTruthDataset(container, proj.value.id, {
      name: 'GT Trap', stage: 'STAGE_1', source: 'MANUAL',
      items: [{ id: 'ex1', recordId: null, title: 'Pos Example', abstract: 'clinical trial', expectedDecision: 'INCLUDE', rationale: 'r' }],
    });
    if (!ds.ok) throw new Error('ds');
    const embedCalls: number[] = [];
    const trapRes = await runTrapFinderOnProject(
      {
        ...container,
        embeddingRunner: {
          embedTexts: vi.fn(async (req) => {
            embedCalls.push(req.texts.length);
            return ok(req.texts.map(() => [0.5, 0.5]));
          }),
        },
      },
      proj.value.id,
      { stage: 'STAGE_1', datasetId: ds.value.id, embeddingProfileId: 'emb_1', limit: 5 },
    );
    expect(trapRes.ok).toBe(true);
    expect(embedCalls.length).toBeGreaterThan(1);
    if (trapRes.ok) expect(trapRes.value.candidateCount).toBe(66);

    const drawn = drawRollingQcBatch(container, proj.value.id, { stage: 'STAGE_1', sampleSize: 5, seed: 'qc-1' });
    expect(drawn.ok).toBe(true);
    if (!drawn.ok) throw new Error('draw');
    expect(drawn.value.batch.items.map((i) => i.recordId)).toEqual([canonId]);

    const rev = recordRollingQcReview(container, proj.value.id, drawn.value.batch.id, {
      recordId: canonId, humanDecision: 'INCLUDE', humanRationale: 'False negative!',
    });
    expect(rev.ok).toBe(true);
    const alerts = container.auditEvents.listByProject(proj.value.id).filter((e) => e.eventType === 'ROLLING_QC_DRIFT_ALERT');
    expect(alerts).toHaveLength(0);

    const prom = promoteRollingQcFalseNegative(container, proj.value.id, drawn.value.batch.id, canonId, 'Confirmed FN');
    expect(prom.ok).toBe(true);
    expect(container.hitlDecisions.listByProtocolStage(proj.value.id, pvId, 1)).toHaveLength(1);
  });
});
