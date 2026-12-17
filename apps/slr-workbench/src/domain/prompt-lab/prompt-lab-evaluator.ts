import { computeBinaryAgreement, round4 } from '@/domain/validation/agreement-stats';
import type { BinaryDecisionPair } from '@/domain/validation/types';
import type { GroundTruthBinaryLabel } from './ground-truth-types';
import { normalizeBinaryDecisionLabel } from './ground-truth-types';
export {
  buildStageEvaluationSchema,
  CRITIC_RESPONSE_SCHEMA,
  splitGroundTruthItems,
  type GroundTruthSplitMode,
} from './prompt-lab-split';

export interface PromptLabPredictionItem {
  readonly itemId: string;
  readonly title: string;
  readonly expectedDecision: GroundTruthBinaryLabel;
  readonly predictedDecision: GroundTruthBinaryLabel | 'UNPARSEABLE';
  readonly matched: boolean;
  readonly errorType: 'NONE' | 'FALSE_POSITIVE' | 'FALSE_NEGATIVE' | 'PARSE_ERROR';
  readonly predictedExclusionCodes: readonly string[];
  readonly expectedExclusionCodes: readonly string[];
  readonly modelRationale: string;
  readonly rawResponsePreview: string;
  readonly durationMs: number;
  readonly costUsd: number;
}

export interface PromptLabMetrics {
  readonly totalItems: number;
  readonly evaluatedItems: number;
  readonly parseErrors: number;
  readonly tp: number;
  readonly fp: number;
  readonly tn: number;
  readonly fn: number;
  readonly accuracy: number;
  readonly precision: number;
  readonly recall: number;
  readonly specificity: number;
  readonly f1Score: number;
  readonly cohensKappa: number | null;
  readonly pabak: number;
  readonly totalCostUsd: number;
  readonly totalDurationMs: number;
}

export interface PromptDiffLine {
  readonly type: 'same' | 'added' | 'removed';
  readonly lineNumberOld: number | null;
  readonly lineNumberNew: number | null;
  readonly text: string;
}

export function stripThinkBlocks(rawText: string): string {
  return rawText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

export function extractJsonCandidate(rawText: string): Record<string, unknown> | null {
  const cleaned = stripThinkBlocks(rawText);
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates = [fenceMatch?.[1]?.trim(), cleaned].filter((s): s is string => Boolean(s));
  for (const text of candidates) {
    try {
      const parsed = JSON.parse(text) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      const firstBrace = text.indexOf('{');
      const lastBrace = text.lastIndexOf('}');
      if (firstBrace >= 0 && lastBrace > firstBrace) {
        try {
          const parsed = JSON.parse(text.slice(firstBrace, lastBrace + 1)) as unknown;
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            return parsed as Record<string, unknown>;
          }
        } catch {
          // continue
        }
      }
    }
  }
  return null;
}

function extractCodes(obj: Record<string, unknown>): string[] {
  const rawList = obj.exclusion_codes ?? obj.violated_criteria ?? obj.codes ?? obj.exclusionCodes;
  const codes: string[] = [];
  if (Array.isArray(rawList)) {
    for (const item of rawList) {
      if (typeof item === 'string' && item.trim()) codes.push(item.trim());
    }
  }
  const primary = obj.primary_exclusion_code ?? obj.primaryCode ?? obj.exclusion_code;
  if (typeof primary === 'string' && primary.trim() && primary.trim().toUpperCase() !== 'NONE' && !codes.includes(primary.trim())) {
    codes.unshift(primary.trim());
  }
  return codes;
}

export function parseModelDecisionOutput(rawText: string): {
  readonly decision: GroundTruthBinaryLabel | 'UNPARSEABLE';
  readonly exclusionCodes: readonly string[];
  readonly rationale: string;
} {
  const cleaned = stripThinkBlocks(rawText);
  const jsonObj = extractJsonCandidate(cleaned);
  if (jsonObj) {
    const rawDecision =
      jsonObj.decision ?? jsonObj.stage1_decision ?? jsonObj.stage2_decision ?? jsonObj.eligibility ?? jsonObj.verdict ?? jsonObj.include;
    let decision: GroundTruthBinaryLabel | 'UNPARSEABLE' = normalizeBinaryDecisionLabel(rawDecision) ?? 'UNPARSEABLE';
    if (decision === 'UNPARSEABLE') {
      const coded = jsonObj.extracted_fields ?? jsonObj.fields ?? jsonObj.coding;
      if (coded && typeof coded === 'object' && !Array.isArray(coded) && Object.keys(coded).length > 0) {
        decision = 'INCLUDE';
      } else if (typeof jsonObj.qa_total === 'number' || typeof jsonObj.qa_score === 'number') {
        const qaVal = Number(jsonObj.qa_total ?? jsonObj.qa_score);
        decision = qaVal > 0 ? 'INCLUDE' : 'EXCLUDE';
      }
    }
    const rationaleRaw = jsonObj.rationale ?? jsonObj.reasoning ?? jsonObj.explanation ?? jsonObj.reason ?? '';
    return {
      decision,
      exclusionCodes: extractCodes(jsonObj),
      rationale: typeof rationaleRaw === 'string' ? rationaleRaw.trim() : '',
    };
  }
  const hasInclude = /\bINCLUDE(?:D)?\b/i.test(cleaned);
  const hasExclude = /\bEXCLUDE(?:D)?\b/i.test(cleaned);
  if (hasInclude && !hasExclude) return { decision: 'INCLUDE', exclusionCodes: [], rationale: cleaned.slice(0, 280) };
  if (hasExclude && !hasInclude) return { decision: 'EXCLUDE', exclusionCodes: [], rationale: cleaned.slice(0, 280) };
  return { decision: 'UNPARSEABLE', exclusionCodes: [], rationale: cleaned.slice(0, 280) };
}

export function scorePromptLabPredictions(
  predictions: readonly PromptLabPredictionItem[]
): PromptLabMetrics {
  const validPairs: BinaryDecisionPair[] = [];
  let parseErrors = 0;
  let totalCostUsd = 0;
  let totalDurationMs = 0;

  for (const p of predictions) {
    totalCostUsd += p.costUsd;
    totalDurationMs += p.durationMs;
    if (p.predictedDecision === 'UNPARSEABLE') {
      parseErrors += 1;
      continue;
    }
    validPairs.push({
      recordId: p.itemId,
      referenceDecision: p.expectedDecision,
      testDecision: p.predictedDecision,
    });
  }

  const report = computeBinaryAgreement(validPairs);
  const totalItems = predictions.length;
  const { tp, fp, tn, fn } = report.matrix;

  return {
    totalItems,
    evaluatedItems: validPairs.length,
    parseErrors,
    tp,
    fp,
    tn,
    fn,
    accuracy: totalItems > 0 ? round4((tp + tn) / totalItems) : 0,
    precision: report.precisionPpv,
    recall: report.sensitivityRecall,
    specificity: report.specificity,
    f1Score: report.f1Score,
    cohensKappa: report.cohensKappa,
    pabak: report.pabak,
    totalCostUsd: Math.round(totalCostUsd * 1_000_000) / 1_000_000,
    totalDurationMs: Math.round(totalDurationMs),
  };
}

export interface PromptDiffLine {
  readonly type: 'same' | 'added' | 'removed';
  readonly lineNumberOld: number | null;
  readonly lineNumberNew: number | null;
  readonly text: string;
}

export function computePromptLineDiff(oldText: string, newText: string): readonly PromptDiffLine[] {
  const a = oldText.split(/\r?\n/);
  const b = newText.split(/\r?\n/);
  const n = a.length;
  const m = b.length;

  if (n * m > 150_000) {
    const out: PromptDiffLine[] = [];
    for (let i = 0; i < n; i++) out.push({ type: 'removed', lineNumberOld: i + 1, lineNumberNew: null, text: a[i]! });
    for (let j = 0; j < m; j++) out.push({ type: 'added', lineNumberOld: null, lineNumberNew: j + 1, text: b[j]! });
    return out;
  }

  const dp: number[][] = Array.from({ length: n + 1 }, () => Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i]![j] = a[i] === b[j] ? 1 + dp[i + 1]![j + 1]! : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
    }
  }

  const diff: PromptDiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      diff.push({ type: 'same', lineNumberOld: i + 1, lineNumberNew: j + 1, text: a[i]! });
      i += 1;
      j += 1;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
      diff.push({ type: 'removed', lineNumberOld: i + 1, lineNumberNew: null, text: a[i]! });
      i += 1;
    } else {
      diff.push({ type: 'added', lineNumberOld: null, lineNumberNew: j + 1, text: b[j]! });
      j += 1;
    }
  }
  while (i < n) {
    diff.push({ type: 'removed', lineNumberOld: i + 1, lineNumberNew: null, text: a[i]! });
    i += 1;
  }
  while (j < m) {
    diff.push({ type: 'added', lineNumberOld: null, lineNumberNew: j + 1, text: b[j]! });
    j += 1;
  }
  return diff;
}
