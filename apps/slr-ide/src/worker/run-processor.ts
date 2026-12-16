import type { AppContainer } from '@/infra/container';
import { executeStage1RunStep } from '@/application/use-cases/run-executor-use-cases';
import { processBatchRunStep } from '@/application/use-cases/batch-run-executor';
import { cancelAndCleanupBatchJobsForRun } from '@/application/use-cases/batch-run-cleanup';
import { checkBudgetCap, estimateSingleRecordCall } from '@/application/use-cases/run-executor-helpers';
import { findActivePrice } from '@/domain/screening/model-data';
import type { RunRecord, ScreeningStage, ServiceTier } from '@/domain/screening/types';
import { getStagePromptAndSchemaConfig } from '@/application/use-cases/run-stage-helper';
import {
  applyCapacityPenalty,
  applySuccessStepUp,
  computeEffectiveConcurrency,
  type AdaptiveConcurrencyState,
} from '@/domain/screening/adaptive-concurrency';

export class WorkerRunProcessor {
  private inFlight = 0;
  private reservedCostUsd = 0;
  private lastDispatchTimeMs = 0;
  private currentRunId: string | null = null;
  private flexAdaptiveState = new Map<string, AdaptiveConcurrencyState>();

  constructor(private readonly onInFlightChange?: () => void) {}

  getInFlightCount(): number {
    return this.inFlight;
  }

  getCurrentRunId(): string | null {
    return this.currentRunId;
  }

  canDispatchNextCall(minDelayMs: number): boolean {
    const now = Date.now();
    return now - this.lastDispatchTimeMs >= minDelayMs;
  }

  markDispatched(): void {
    this.lastDispatchTimeMs = Date.now();
  }

  async processActiveRunsStep(container: AppContainer): Promise<number> {
    let dispatched = 0;

    for (const project of container.projects.listAll()) {
      const runs = container.screening.listRuns(project.id);
      for (const run of runs) {
        if (run.status === 'CANCELLED' && run.serviceTier === 'batch' && container.batchLlmProvider && this.inFlight === 0) {
          await cancelAndCleanupBatchJobsForRun({
            deps: container, batchProvider: container.batchLlmProvider, projectId: project.id, runId: run.id,
          });
          continue;
        }

        if (run.status === 'PAUSING') {
          const runningJobs = container.screening
            .listJobsByRun(project.id, run.id)
            .filter((j) => j.status === 'RUNNING');
          if (runningJobs.length === 0) {
            container.screening.updateRunStatusAndCounters(project.id, run.id, { status: 'PAUSED' });
          }
          continue;
        }

        if (
          run.status === 'RUNNING' &&
          (run.stage === 'STAGE_1' || run.stage === 'STAGE_2' || run.stage === 'STAGE_3' || run.stage === 'STAGE_4')
        ) {
          if (run.provider === 'MOCK' && process.env.SLR_E2E !== '1' && !process.env.VITEST) {
            container.screening.updateRunStatusAndCounters(project.id, run.id, {
              status: 'FAILED',
              finishedAt: container.clock.nowIso(),
            });
            continue;
          }
          this.currentRunId = run.id;
          if (run.serviceTier === 'batch') {
            if (container.batchLlmProvider && this.inFlight === 0) {
              this.inFlight += 1;
              dispatched += 1;
              this.onInFlightChange?.();
              processBatchRunStep(container, project.id, run.id)
                .catch((err) => {
                  console.error(`[WorkerRunProcessor] Batch step error for run ${run.id}:`, err);
                })
                .finally(() => {
                  this.inFlight = Math.max(0, this.inFlight - 1);
                  this.onInFlightChange?.();
                });
            }
            const hasFallbackJobs = container.screening
              .listJobsByRun(project.id, run.id)
              .some((j) => j.status === 'QUEUED' && j.fallbackMode === 'LIVE_STREAMING');
            if (!hasFallbackJobs) {
              continue;
            }
          }
          const batchSize = run.provider === 'MOCK' ? 50 : 1;
          const effectiveConcurrency = this.getEffectiveConcurrency(container, run);
          const maxConcurrency = Math.max(1, Math.min(10, effectiveConcurrency));
          const availableSlots = maxConcurrency - this.inFlight;
          if (availableSlots <= 0) {
            continue;
          }

          if (
            run.provider !== 'MOCK' &&
            run.minDelayMs > 0 &&
            !this.canDispatchNextCall(run.minDelayMs)
          ) {
            continue;
          }

          const callCost = this.estimateSingleCallCost(container, project.id, run) * batchSize;
          const actualSpentUsd = Math.max(
            container.screening.sumLlmCallsCostByRun(project.id, run.id),
            run.spentUsd
          );
          if (
            run.budgetCapUsd > 0 &&
            actualSpentUsd + this.reservedCostUsd + callCost > run.budgetCapUsd
          ) {
            if (this.inFlight === 0) {
              checkBudgetCap(container, project.id, { ...run, spentUsd: actualSpentUsd }, callCost, this.reservedCostUsd);
            }
            continue;
          }

          this.inFlight += 1;
          this.reservedCostUsd += callCost;
          this.markDispatched();
          dispatched += 1;
          this.onInFlightChange?.();

          // Dispatch asynchronous step
          executeStage1RunStep(container, project.id, run.id, batchSize, (outcome) => {
            this.handleFlexCallOutcome(container, run, outcome);
          })
            .catch(async (error: unknown) => {
              const errMsg = error instanceof Error ? error.message : String(error);
              console.error(`[WorkerRunProcessor] Error executing step for run ${run.id}:`, error);
              try {
                const runningJobs = container.screening
                  .listJobsByRun(project.id, run.id)
                  .filter(
                    (j) =>
                      j.status === 'RUNNING' &&
                      (j.claimedBy === 'worker' ||
                        j.claimedBy === `worker:${process.pid}` ||
                        j.claimedBy === `worker-${process.pid}`)
                  );
                for (const job of runningJobs) {
                  container.screening.updateJobStatus(project.id, job.id, {
                    status: 'FAILED',
                    lastError: `Worker step error: ${errMsg}`,
                    updatedAt: container.clock.nowIso(),
                  });
                  container.screening.incrementRunCounters(project.id, run.id, {
                    failedJobs: 1,
                  });
                }
              } catch (subErr) {
                console.error(`[WorkerRunProcessor] Failed to record error on jobs for run ${run.id}:`, subErr);
              }
            })
            .finally(() => {
              this.inFlight = Math.max(0, this.inFlight - 1);
              this.reservedCostUsd = Math.max(0, this.reservedCostUsd - callCost);
              if (this.inFlight === 0) {
                this.currentRunId = null;
              }
              const currentRun = container.screening.findRunById(project.id, run.id);
              if (currentRun?.status === 'PAUSING') {
                const remJobs = container.screening.listJobsByRun(project.id, run.id).filter((j) => j.status === 'RUNNING');
                if (remJobs.length === 0) {
                  container.screening.updateRunStatusAndCounters(project.id, run.id, { status: 'PAUSED' });
                }
              }
              this.onInFlightChange?.();
            });
        }
      }
    }

    return dispatched;
  }

  private estimateSingleCallCost(
    container: AppContainer,
    projectId: string,
    run: RunRecord
  ): number {
    if (
      run.provider === 'MOCK' ||
      run.provider === 'OLLAMA' ||
      run.provider === 'LOCAL_OPENAI'
    ) {
      return 0;
    }
    const protocol = container.protocols.findById(projectId, run.protocolVersionId);
    if (!protocol) return 0;
    const stage: ScreeningStage =
      run.stage === 'STAGE_2' || run.stage === 'STAGE_3' || run.stage === 'STAGE_4' ? run.stage : 'STAGE_1';
    const stageCfg = getStagePromptAndSchemaConfig(protocol, stage);
    const spec = container.screening.findModelSpec(run.modelId);
    const prices = container.screening.findModelPrices(run.modelId);
    const serviceTier: ServiceTier = run.serviceTier ?? 'standard';
    const activePrice = findActivePrice(
      prices,
      run.modelId,
      serviceTier,
      container.clock.nowIso()
    );

    const est = estimateSingleRecordCall({
      deps: container,
      projectId,
      run,
      stage,
      systemPrompt: stageCfg.systemPrompt,
      spec,
      activePrice,
    });
    return est.estimatedCostUsd;
  }

  getEffectiveConcurrency(container: AppContainer, run: RunRecord): number {
    if (run.serviceTier !== 'flex') {
      return run.concurrency;
    }
    const nowMs = container.clock.nowMs();
    let state = this.flexAdaptiveState.get(run.id);
    if (!state) {
      const saved = container.appSettings.get<AdaptiveConcurrencyState>(
        `screening.adaptive_concurrency.${run.id}`
      );
      state = saved ?? { effectiveConcurrency: run.concurrency, penaltyUntilMs: null };
      this.flexAdaptiveState.set(run.id, state);
    }
    const effective = computeEffectiveConcurrency(state, run.concurrency, nowMs);
    if (state.penaltyUntilMs !== null && nowMs >= state.penaltyUntilMs) {
      state = { effectiveConcurrency: run.concurrency, penaltyUntilMs: null };
      this.flexAdaptiveState.set(run.id, state);
      container.appSettings.set(`screening.adaptive_concurrency.${run.id}`, state, container.clock.nowIso());
      console.log(`[WorkerRunProcessor] Flex penalty expired for run ${run.id}. Restored concurrency to ${run.concurrency}`);
    }
    return effective;
  }

  handleFlexCallOutcome(
    container: AppContainer,
    run: RunRecord,
    outcome: { success: boolean; errorCode?: string | null }
  ): void {
    if (run.serviceTier !== 'flex') return;
    const nowMs = container.clock.nowMs();
    let state = this.flexAdaptiveState.get(run.id) ?? {
      effectiveConcurrency: run.concurrency,
      penaltyUntilMs: null,
    };
    const norm = String(outcome.errorCode ?? '').trim().toUpperCase();
    if (!outcome.success && (norm === '503' || norm === '504' || norm === 'GATEWAY_TIMEOUT')) {
      state = applyCapacityPenalty(state.effectiveConcurrency, nowMs);
      this.flexAdaptiveState.set(run.id, state);
      container.appSettings.set(`screening.adaptive_concurrency.${run.id}`, state, container.clock.nowIso());
      console.log(
        `[WorkerRunProcessor] Flex ${outcome.errorCode} on run ${run.id}. Halving effective concurrency to ${state.effectiveConcurrency} for 10 min.`
      );
    } else if (outcome.success) {
      if (state.penaltyUntilMs !== null) {
        const next = applySuccessStepUp(state, run.concurrency, nowMs);
        if (next.effectiveConcurrency !== state.effectiveConcurrency || next.penaltyUntilMs !== state.penaltyUntilMs) {
          state = next;
          this.flexAdaptiveState.set(run.id, state);
          container.appSettings.set(`screening.adaptive_concurrency.${run.id}`, state, container.clock.nowIso());
          console.log(
            `[WorkerRunProcessor] Flex success on run ${run.id}. Stepping up concurrency to ${state.effectiveConcurrency}.`
          );
        }
      }
    }
  }
}
