import { describe, expect, it } from 'vitest';
import { createContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { createProtocolFromStarterTemplate } from '../use-cases/custom-protocol-use-cases';
import { upsertModelProfile } from '../use-cases/model-profiles-use-cases';
import { createGroundTruthDataset } from '../use-cases/ground-truth-use-cases';
import { createPromptLabExperiment } from '../use-cases/prompt-lab-use-cases';
import { evaluatePromptLabCandidate } from '../use-cases/prompt-lab-critic-use-cases';
import {
  exportEdgeCasesToGroundTruth,
  harvestEdgeCasesFromProject,
  listEdgeCases,
  pinEdgeCase,
  removeEdgeCase,
  runTrapFinderOnProject,
  type EdgeCaseUseCaseDeps,
} from '../use-cases/edge-case-use-cases';
import {
  deleteConsistencyBenchRun,
  listConsistencyBenchRuns,
  runInterModelMatrixBench,
  runIntraModelStabilityBench,
  type ConsistencyBenchDeps,
} from '../use-cases/consistency-bench-use-cases';
import {
  drawRollingQcBatch,
  getRollingQcState,
  recordRollingQcReview,
  updateRollingQcConfig,
} from '../use-cases/rolling-qc-use-cases';
import { err, ok } from '@/domain/shared/result';
import type { EmbeddingRunnerPort, PromptLabModelRunnerPort } from '../ports';

describe('M4 integration — edge cases, trap finder, intra/inter bench & rolling QC', () => {
  it('runs full M4 workflow with project isolation, hybrid trap fallback, stability/matrix runs & drift alerts', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    const p1 = createProject(container, { name: 'M4 Biomarker Study', description: 'Clinical' });
    const p2 = createProject(container, { name: 'Isolated Project', description: 'Other' });
    expect(p1.ok && p2.ok).toBe(true);
    if (!p1.ok || !p2.ok) return;
    const projectId = p1.value.id;
    const otherId = p2.value.id;

    const protoRes = createProtocolFromStarterTemplate(container, projectId, {
      templateId: 'pico_clinical', domainContext: 'Clinical Medicine',
    });
    expect(protoRes.ok).toBe(true);

    const gtRes = createGroundTruthDataset(container, projectId, {
      name: 'M4 Gold Set',
      stage: 'STAGE_1',
      csvText: [
        'title,abstract,expected_decision,rationale',
        '"Human Biomarker Cohort","Prospective clinical trial",INCLUDE,"Valid"',
        '"Ambiguous Wearable Sensor","Cardiac biomarker sensor feasibility",INCLUDE,"Edge case"',
        '"Mouse Preclinical Model","Murine cardiac injury",EXCLUDE,"Animal"',
      ].join('\n'),
    });
    expect(gtRes.ok).toBe(true);
    if (!gtRes.ok) return;

    const alpha = upsertModelProfile(container, {
      label: 'Peer Alpha', provider: 'OLLAMA', modelId: 'alpha-7b', peerClass: 'local-7b', baseUrl: 'http://127.0.0.1:11434',
    });
    const beta = upsertModelProfile(container, {
      label: 'Peer Beta', provider: 'LOCAL_OPENAI', modelId: 'beta-7b', peerClass: 'local-7b', baseUrl: 'http://127.0.0.1:8080/v1',
    });
    const gamma = upsertModelProfile(container, {
      label: 'Cloud Large', provider: 'OPENAI', modelId: 'gpt-5', peerClass: 'frontier',
    });
    expect(alpha.ok && beta.ok && gamma.ok).toBe(true);
    if (!alpha.ok || !beta.ok || !gamma.ok) return;

    let alphaAmbiguousCalls = 0;
    const runner: PromptLabModelRunnerPort = {
      async generateWithProfile(input) {
        let decision = 'EXCLUDE';
        if (input.userPrompt.includes('Human Biomarker Cohort')) {
          decision = 'INCLUDE';
        } else if (input.userPrompt.includes('Ambiguous Wearable Sensor')) {
          if (input.profile.id === alpha.value.id) {
            alphaAmbiguousCalls += 1;
            decision = alphaAmbiguousCalls % 2 === 1 ? 'EXCLUDE' : 'INCLUDE';
          } else {
            decision = 'INCLUDE';
          }
        }
        return {
          ok: true, status: 'completed', provider: input.profile.provider, modelId: input.profile.modelId,
          responseText: JSON.stringify({ decision, rationale: 'Mocked' }),
          reasoningTrace: null, strippedReasoningChars: 0, durationMs: 8,
          inputTokens: 30, outputTokens: 15, thinkingTokens: 0, tokensPerSecond: 100, costUsd: 0, isLocal: true,
          errorCode: null, errorMessage: null,
        };
      },
    };

    // Prompt Lab baseline eval creates a failure on Ambiguous Wearable Sensor
    const expRes = createPromptLabExperiment(container, projectId, {
      name: 'M4 Baseline', stage: 'STAGE_1', groundTruthDatasetId: gtRes.value.id,
    });
    expect(expRes.ok).toBe(true);
    if (!expRes.ok) return;
    await evaluatePromptLabCandidate({ ...container, modelRunner: runner }, projectId, expRes.value.id, {
      candidateId: expRes.value.activeCandidateId, modelProfileId: alpha.value.id,
    });

    // Edge cases: manual pin + harvest + export + Trap Finder (hybrid + fallback) + project isolation
    const ecDeps: EdgeCaseUseCaseDeps = {
      ...container,
      embeddingRunner: {
        async embedTexts(inp) {
          if (inp.profile.id === gamma.value.id) return err('VALIDATION_ERROR', 'No embedding');
          return ok(inp.texts.map((_, i) => [i + 1, 0.5]));
        },
      } satisfies EmbeddingRunnerPort,
    };
    const pinRes = pinEdgeCase(ecDeps, projectId, { title: 'Manual Boundary', abstract: 'Abs', stage: 'STAGE_1', expectedDecision: 'INCLUDE' });
    expect(pinRes.ok).toBe(true);
    const harvRes = harvestEdgeCasesFromProject(ecDeps, projectId, { stage: 'STAGE_1' });
    expect(harvRes.ok && harvRes.value.addedCount >= 1).toBe(true);
    const expGt = exportEdgeCasesToGroundTruth(ecDeps, projectId, { stage: 'STAGE_1' });
    expect(expGt.ok && expGt.value.items.length >= 1).toBe(true);
    const hybridTraps = await runTrapFinderOnProject(ecDeps, projectId, { stage: 'STAGE_1', datasetId: gtRes.value.id, embeddingProfileId: alpha.value.id });
    expect(hybridTraps.ok && hybridTraps.value.scoringMode === 'HYBRID_EMBEDDING').toBe(true);
    const fallbackTraps = await runTrapFinderOnProject(ecDeps, projectId, { stage: 'STAGE_1', datasetId: gtRes.value.id, embeddingProfileId: gamma.value.id });
    expect(fallbackTraps.ok && fallbackTraps.value.scoringMode === 'TF_IDF' && Boolean(fallbackTraps.value.warning)).toBe(true);
    expect(listEdgeCases(ecDeps, otherId)).toMatchObject({ ok: true, value: [] });
    if (pinRes.ok && pinRes.value[0]) expect(removeEdgeCase(ecDeps, projectId, pinRes.value[0].id).ok).toBe(true);

    // Consistency bench: R=3 intra-model + K=2 inter-model (peer class guard)
    const cbDeps: ConsistencyBenchDeps = { ...container, modelRunner: runner };
    const intraRes = await runIntraModelStabilityBench(cbDeps, projectId, {
      name: 'Alpha 3x', stage: 'STAGE_1', sourceKind: 'GROUND_TRUTH', datasetId: gtRes.value.id,
      modelProfileId: alpha.value.id, repeatCount: 3, temperatureOverride: 0.3,
    });
    expect(intraRes.ok && intraRes.value.kind === 'INTRA_STABILITY').toBe(true);
    if (intraRes.ok && intraRes.value.kind === 'INTRA_STABILITY') {
      expect(intraRes.value.intraReport.unstableItemIds.length).toBe(1);
    }

    const mismatch = await runInterModelMatrixBench(cbDeps, projectId, {
      name: 'Bad Peer', stage: 'STAGE_1', sourceKind: 'GROUND_TRUTH', datasetId: gtRes.value.id,
      modelProfileIds: [alpha.value.id, gamma.value.id], enforceSamePeerClass: true,
    });
    expect(mismatch.ok).toBe(false);

    const interRes = await runInterModelMatrixBench(cbDeps, projectId, {
      name: 'Peer Matrix', stage: 'STAGE_1', sourceKind: 'GROUND_TRUTH', datasetId: gtRes.value.id,
      modelProfileIds: [alpha.value.id, beta.value.id], enforceSamePeerClass: true,
    });
    expect(interRes.ok && interRes.value.kind === 'INTER_MATRIX').toBe(true);
    expect(listConsistencyBenchRuns(cbDeps, projectId).ok).toBe(true);
    if (intraRes.ok) expect(deleteConsistencyBenchRun(cbDeps, projectId, intraRes.value.id).ok).toBe(true);

    // Rolling QC: config + draw deterministic batch + record human review triggering DRIFT_ALERT
    expect(updateRollingQcConfig(container, projectId, { sampleRatePct: 20, minBatchSize: 2, minAgreementThreshold: 0.9, maxFalseNegativeRate: 0.05 }).ok).toBe(true);
    const drawRes = drawRollingQcBatch(container, projectId, { stage: 'STAGE_1', sampleSize: 2, seed: 'm4-seed' });
    expect(drawRes.ok).toBe(true);
    if (!drawRes.ok) return;
    const firstItem = drawRes.value.batch.items[0]!;
    const opposite: 'INCLUDE' | 'EXCLUDE' = firstItem.aiDecision === 'INCLUDE' ? 'EXCLUDE' : 'INCLUDE';
    let revRes = recordRollingQcReview(container, projectId, drawRes.value.batch.id, {
      recordId: firstItem.recordId, humanDecision: opposite, humanRationale: 'Spot-check override',
    });
    if (drawRes.value.batch.items.length >= 2) {
      expect(revRes.ok && revRes.value.batch.summary.alertStatus === 'WARNING').toBe(true);
      const secondItem = drawRes.value.batch.items[1]!;
      revRes = recordRollingQcReview(container, projectId, drawRes.value.batch.id, {
        recordId: secondItem.recordId,
        humanDecision: secondItem.aiDecision === 'INCLUDE' ? 'EXCLUDE' : 'INCLUDE',
        humanRationale: 'Spot-check override 2',
      });
    }
    expect(revRes.ok && revRes.value.batch.summary.alertStatus === 'DRIFT_ALERT').toBe(true);
    expect(getRollingQcState(container, projectId).ok).toBe(true);

    // Additional branch coverage: EDGE_CASES source, harvest after stability/matrix, and missing project guards
    expect(harvestEdgeCasesFromProject(ecDeps, projectId, { stage: 'STAGE_1' }).ok).toBe(true);
    expect((await runIntraModelStabilityBench(cbDeps, projectId, {
      name: 'Edge Intra', stage: 'STAGE_1', sourceKind: 'EDGE_CASES', modelProfileId: alpha.value.id, repeatCount: 2,
    })).ok).toBe(true);
    expect((await runInterModelMatrixBench(cbDeps, projectId, {
      name: 'Edge Inter', stage: 'STAGE_1', sourceKind: 'EDGE_CASES', modelProfileIds: [alpha.value.id, beta.value.id],
    })).ok).toBe(true);
    expect(drawRollingQcBatch(container, projectId, { stage: 'STAGE_1', excludeAlreadySampled: false }).ok).toBe(true);
    expect(listEdgeCases(ecDeps, 'missing-proj').ok).toBe(false);
    expect(pinEdgeCase(ecDeps, 'missing-proj', {}).ok).toBe(false);
    expect(removeEdgeCase(ecDeps, projectId, 'missing-ec').ok).toBe(false);
    expect(deleteConsistencyBenchRun(cbDeps, projectId, 'missing-run').ok).toBe(false);
    expect(getRollingQcState(container, 'missing-proj').ok).toBe(false);
    expect(recordRollingQcReview(container, projectId, 'missing-batch', { recordId: 'r', humanDecision: 'INCLUDE' }).ok).toBe(false);
    expect(updateRollingQcConfig(container, 'missing-proj', {}).ok).toBe(false);
    expect(drawRollingQcBatch(container, 'missing-proj', { stage: 'STAGE_1' }).ok).toBe(false);
    expect(drawRollingQcBatch(container, projectId, { stage: 'STAGE_3' }).ok).toBe(false);
    expect(recordRollingQcReview(container, projectId, drawRes.value.batch.id, { recordId: 'missing-rec', humanDecision: 'INCLUDE' }).ok).toBe(false);
    expect(exportEdgeCasesToGroundTruth(ecDeps, projectId, { stage: 'STAGE_4' }).ok).toBe(false);
    expect((await runTrapFinderOnProject(ecDeps, projectId, { stage: 'STAGE_1' })).ok).toBe(true);
    expect((await runTrapFinderOnProject(ecDeps, projectId, { stage: 'STAGE_1', datasetId: 'missing-ds' })).ok).toBe(false);
    for (const st of ['STAGE_2', 'STAGE_3', 'STAGE_4'] as const) {
      await runIntraModelStabilityBench(cbDeps, projectId, {
        name: `Intra ${st}`, stage: st, sourceKind: 'GROUND_TRUTH', datasetId: gtRes.value.id,
        modelProfileId: alpha.value.id, repeatCount: 2, maxItems: 1,
      });
    }
    expect((await runIntraModelStabilityBench(cbDeps, projectId, { name: 'Bad', stage: 'STAGE_1', sourceKind: 'EDGE_CASES', modelProfileId: alpha.value.id, repeatCount: 99 })).ok).toBe(false);
    expect((await runIntraModelStabilityBench(cbDeps, projectId, { name: 'NoProf', stage: 'STAGE_1', sourceKind: 'EDGE_CASES', modelProfileId: 'missing', repeatCount: 2 })).ok).toBe(false);
    expect((await runInterModelMatrixBench(cbDeps, projectId, { name: 'One', stage: 'STAGE_1', sourceKind: 'EDGE_CASES', modelProfileIds: [alpha.value.id] })).ok).toBe(false);
    expect((await runIntraModelStabilityBench(cbDeps, projectId, { name: 'NoEdge', stage: 'STAGE_4', sourceKind: 'EDGE_CASES', modelProfileId: alpha.value.id, repeatCount: 2 })).ok).toBe(false);
    expect((await runIntraModelStabilityBench(cbDeps, projectId, { name: 'NoDs', stage: 'STAGE_1', sourceKind: 'GROUND_TRUTH', datasetId: 'missing-ds', modelProfileId: alpha.value.id, repeatCount: 2 })).ok).toBe(false);
    expect((await runInterModelMatrixBench(cbDeps, projectId, { name: 'MissProf', stage: 'STAGE_1', sourceKind: 'GROUND_TRUTH', datasetId: gtRes.value.id, modelProfileIds: [alpha.value.id, 'missing'] })).ok).toBe(false);
    expect((await runIntraModelStabilityBench({ ...cbDeps, modelRunner: undefined }, projectId, { name: 'NoRun', stage: 'STAGE_1', sourceKind: 'EDGE_CASES', modelProfileId: alpha.value.id, repeatCount: 2 })).ok).toBe(false);
    expect((await runInterModelMatrixBench({ ...cbDeps, modelRunner: undefined }, projectId, { name: 'NoRun', stage: 'STAGE_1', sourceKind: 'EDGE_CASES', modelProfileIds: [alpha.value.id, beta.value.id] })).ok).toBe(false);
    expect(harvestEdgeCasesFromProject(ecDeps, 'missing-proj', { stage: 'STAGE_1' }).ok).toBe(false);
    expect(exportEdgeCasesToGroundTruth(ecDeps, 'missing-proj', { stage: 'STAGE_1' }).ok).toBe(false);
    expect((await runTrapFinderOnProject(ecDeps, 'missing-proj', { stage: 'STAGE_1' })).ok).toBe(false);
  });
});
