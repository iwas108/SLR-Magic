import { err, ok, type Result } from '@/domain/shared/result';
import type { GroundTruthStage } from './ground-truth-types';
import {
  extractJsonCandidate,
  type PromptLabMetrics,
  type PromptLabPredictionItem,
} from './prompt-lab-evaluator';

export interface CriticLoopConfig {
  readonly maxIterations: number;
  readonly targetRecall: number;
  readonly targetF1: number;
  readonly targetKappa: number;
  readonly allowRecallRegression: boolean;
}

export interface PromptLabCandidateVersion {
  readonly versionId: string;
  readonly versionNumber: number;
  readonly label: string;
  readonly author: 'HUMAN' | 'CRITIC_PROPOSAL';
  readonly systemPrompt: string;
  readonly userPrompt: string;
  readonly criticSummary?: string;
  readonly parentVersionId?: string | null;
  readonly modelProfileId?: string | null;
  readonly metrics?: PromptLabMetrics | null;
  readonly predictions?: readonly PromptLabPredictionItem[];
  readonly promotedToProtocolVersionId?: string | null;
  readonly createdAt: string;
}

export interface PromptLabExperiment {
  readonly id: string;
  readonly projectId: string;
  readonly name: string;
  readonly stage: GroundTruthStage;
  readonly groundTruthDatasetId: string;
  readonly protocolVersionId: string;
  readonly activeCandidateId: string;
  readonly candidates: readonly PromptLabCandidateVersion[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export const DEFAULT_CRITIC_LOOP_CONFIG: CriticLoopConfig = {
  maxIterations: 3,
  targetRecall: 0.95,
  targetF1: 0.85,
  targetKappa: 0.75,
  allowRecallRegression: false,
};

export function normalizeCriticLoopConfig(raw: unknown): Result<CriticLoopConfig> {
  if (raw === undefined || raw === null) return ok(DEFAULT_CRITIC_LOOP_CONFIG);
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return err('VALIDATION_ERROR', 'Critic loop configuration must be an object.');
  }
  const obj = raw as Record<string, unknown>;
  const maxIter = typeof obj.maxIterations === 'number' && Number.isFinite(obj.maxIterations)
    ? Math.trunc(obj.maxIterations)
    : DEFAULT_CRITIC_LOOP_CONFIG.maxIterations;
  if (maxIter < 1 || maxIter > 5) {
    return err('VALIDATION_ERROR', 'Critic loop maxIterations must be between 1 and 5.');
  }
  const targetRecall = typeof obj.targetRecall === 'number' && Number.isFinite(obj.targetRecall)
    ? obj.targetRecall : DEFAULT_CRITIC_LOOP_CONFIG.targetRecall;
  const targetF1 = typeof obj.targetF1 === 'number' && Number.isFinite(obj.targetF1)
    ? obj.targetF1 : DEFAULT_CRITIC_LOOP_CONFIG.targetF1;
  const targetKappa = typeof obj.targetKappa === 'number' && Number.isFinite(obj.targetKappa)
    ? obj.targetKappa : DEFAULT_CRITIC_LOOP_CONFIG.targetKappa;
  if (targetRecall < 0 || targetRecall > 1 || targetF1 < 0 || targetF1 > 1 || targetKappa < -1 || targetKappa > 1) {
    return err('VALIDATION_ERROR', 'Critic target metrics must be within valid probability/kappa bounds.');
  }
  return ok({
    maxIterations: maxIter,
    targetRecall,
    targetF1,
    targetKappa,
    allowRecallRegression: typeof obj.allowRecallRegression === 'boolean'
      ? obj.allowRecallRegression
      : DEFAULT_CRITIC_LOOP_CONFIG.allowRecallRegression,
  });
}

export function hasReachedCriticTargets(
  metrics: PromptLabMetrics,
  config: CriticLoopConfig
): boolean {
  const kappaOk = metrics.cohensKappa !== null
    ? metrics.cohensKappa >= config.targetKappa
    : config.targetKappa <= 0;
  return (
    metrics.parseErrors === 0 &&
    metrics.recall >= config.targetRecall &&
    metrics.f1Score >= config.targetF1 &&
    kappaOk
  );
}

export function isCandidateImprovement(
  previous: PromptLabMetrics,
  next: PromptLabMetrics,
  config: CriticLoopConfig
): { readonly improved: boolean; readonly reason: string } {
  if (!config.allowRecallRegression && next.recall + 1e-9 < previous.recall) {
    return {
      improved: false,
      reason: `Blocked by recall regression guard (${(previous.recall * 100).toFixed(1)}% -> ${(next.recall * 100).toFixed(1)}%).`,
    };
  }
  if (next.parseErrors < previous.parseErrors && next.f1Score + 1e-9 >= previous.f1Score) {
    return { improved: true, reason: `Reduced parse errors (${previous.parseErrors} -> ${next.parseErrors}).` };
  }
  if (next.f1Score > previous.f1Score + 1e-4) {
    return { improved: true, reason: `Improved F1 score (${(previous.f1Score * 100).toFixed(1)}% -> ${(next.f1Score * 100).toFixed(1)}%).` };
  }
  if (Math.abs(next.f1Score - previous.f1Score) <= 1e-4 && next.recall > previous.recall + 1e-4) {
    return { improved: true, reason: `Improved recall at equal F1 (${(previous.recall * 100).toFixed(1)}% -> ${(next.recall * 100).toFixed(1)}%).` };
  }
  if (
    Math.abs(next.f1Score - previous.f1Score) <= 1e-4 &&
    (next.cohensKappa ?? -1) > (previous.cohensKappa ?? -1) + 1e-4
  ) {
    return { improved: true, reason: 'Improved Cohen\'s kappa at equal F1.' };
  }
  return { improved: false, reason: 'No improvement in F1, recall, kappa, or parse reliability.' };
}

export function buildCriticMetaPrompt(params: {
  readonly stage: GroundTruthStage;
  readonly currentSystemPrompt: string;
  readonly currentUserPrompt: string;
  readonly metrics: PromptLabMetrics;
  readonly failures: readonly PromptLabPredictionItem[];
  readonly config: CriticLoopConfig;
}): { readonly systemPrompt: string; readonly userPrompt: string } {
  const failureLines = params.failures.slice(0, 12).map((f, idx) => (
    `${idx + 1}. [${f.errorType}] "${f.title}" | Expected=${f.expectedDecision} | Predicted=${f.predictedDecision} | Model rationale: ${f.modelRationale || '(none)'}`
  ));
  return {
    systemPrompt: [
      'You are an expert Systematic Literature Review prompt engineer and methodological critic.',
      `Refine the ${params.stage} screening prompt to eliminate false negatives, false positives, and JSON formatting errors.`,
      'Preserve all {{placeholder}} variables (such as {{title}}, {{abstract}}, {{full_text}}) in userPrompt.',
      'Return ONLY a JSON object with keys: "proposed_system_prompt", "proposed_user_prompt", and "change_summary".',
    ].join('\n'),
    userPrompt: [
      `Target thresholds: recall >= ${params.config.targetRecall}, F1 >= ${params.config.targetF1}, kappa >= ${params.config.targetKappa}.`,
      `Current metrics: accuracy=${params.metrics.accuracy}, precision=${params.metrics.precision}, recall=${params.metrics.recall}, f1=${params.metrics.f1Score}, kappa=${params.metrics.cohensKappa ?? 'n/a'}, parseErrors=${params.metrics.parseErrors}.`,
      '',
      'Current systemPrompt:',
      params.currentSystemPrompt,
      '',
      'Current userPrompt:',
      params.currentUserPrompt,
      '',
      `Failure cases (${params.failures.length} total, showing up to 12):`,
      failureLines.length > 0 ? failureLines.join('\n') : '(none)',
    ].join('\n'),
  };
}

export function parseCriticProposalOutput(
  rawText: string,
  currentSystemPrompt: string,
  currentUserPrompt: string
): Result<{
  readonly proposedSystemPrompt: string;
  readonly proposedUserPrompt: string;
  readonly changeSummary: string;
}> {
  const jsonObj = extractJsonCandidate(rawText);
  if (!jsonObj) {
    return err('VALIDATION_ERROR', 'Critic output did not contain a valid JSON proposal.');
  }
  const sys = typeof jsonObj.proposed_system_prompt === 'string'
    ? jsonObj.proposed_system_prompt.trim()
    : '';
  const usr = typeof jsonObj.proposed_user_prompt === 'string' && jsonObj.proposed_user_prompt.trim()
    ? jsonObj.proposed_user_prompt.trim()
    : currentUserPrompt;
  const summary = typeof jsonObj.change_summary === 'string' && jsonObj.change_summary.trim()
    ? jsonObj.change_summary.trim()
    : 'Critic refinement proposal';
  if (!sys) {
    return err('VALIDATION_ERROR', 'Critic proposal returned an empty proposed_system_prompt.');
  }
  if (sys === currentSystemPrompt.trim() && usr === currentUserPrompt.trim()) {
    return err('VALIDATION_ERROR', 'Critic proposal did not modify the prompt.');
  }
  if (currentUserPrompt.includes('{{title}}') && !usr.includes('{{title}}')) {
    return err('VALIDATION_ERROR', 'Critic proposal stripped required {{title}} placeholder from userPrompt.');
  }
  return ok({
    proposedSystemPrompt: sys,
    proposedUserPrompt: usr,
    changeSummary: summary,
  });
}
