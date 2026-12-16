import { describe, expect, it } from 'vitest';
import {
  formatGroundTruthSourceLabel,
  formatGroundTruthStageLabel,
  normalizeBinaryDecisionLabel,
  parseGroundTruthCsv,
  stageNumberFromGroundTruthStage,
  validateGroundTruthDataset,
  validateGroundTruthItem,
} from '@/domain/prompt-lab/ground-truth-types';
import {
  computePromptLineDiff,
  extractJsonCandidate,
  parseModelDecisionOutput,
  scorePromptLabPredictions,
  stripThinkBlocks,
  type PromptLabPredictionItem,
} from '@/domain/prompt-lab/prompt-lab-evaluator';
import {
  buildCriticMetaPrompt,
  DEFAULT_CRITIC_LOOP_CONFIG,
  hasReachedCriticTargets,
  isCandidateImprovement,
  normalizeCriticLoopConfig,
  parseCriticProposalOutput,
} from '@/domain/prompt-lab/critic-loop-policy';

describe('M3 domain — ground truth, evaluator & critic loop policy', () => {
  it('normalizes binary labels, validates items/datasets, and formats labels', () => {
    expect(normalizeBinaryDecisionLabel(true)).toBe('INCLUDE');
    expect(normalizeBinaryDecisionLabel(false)).toBe('EXCLUDE');
    expect(normalizeBinaryDecisionLabel(1)).toBe('INCLUDE');
    expect(normalizeBinaryDecisionLabel(0)).toBe('EXCLUDE');
    expect(normalizeBinaryDecisionLabel(2)).toBeNull();
    expect(normalizeBinaryDecisionLabel({})).toBeNull();
    expect(normalizeBinaryDecisionLabel('included')).toBe('INCLUDE');
    expect(normalizeBinaryDecisionLabel('rejected')).toBe('EXCLUDE');
    expect(normalizeBinaryDecisionLabel('maybe')).toBeNull();
    expect(normalizeBinaryDecisionLabel(null)).toBeNull();

    expect(stageNumberFromGroundTruthStage('STAGE_1')).toBe(1);
    expect(stageNumberFromGroundTruthStage('STAGE_2')).toBe(2);
    expect(stageNumberFromGroundTruthStage('STAGE_3')).toBe(3);
    expect(stageNumberFromGroundTruthStage('STAGE_4')).toBe(4);
    expect(formatGroundTruthStageLabel('STAGE_1')).toContain('Stage 1');
    expect(formatGroundTruthStageLabel('STAGE_2')).toContain('Stage 2');
    expect(formatGroundTruthStageLabel('STAGE_3')).toContain('Stage 3');
    expect(formatGroundTruthStageLabel('STAGE_4')).toContain('Stage 4');
    for (const src of ['MANUAL', 'CSV_IMPORT', 'JSON_IMPORT', 'TRACK_A_CONSENSUS', 'TRACK_B_CALIBRATION', 'HUMAN_REVIEW_SYNC'] as const) {
      expect(formatGroundTruthSourceLabel(src).length).toBeGreaterThan(3);
    }

    expect(validateGroundTruthItem(null, 'x').ok).toBe(false);
    expect(validateGroundTruthItem({ title: '', expectedDecision: 'INCLUDE' }, 'x').ok).toBe(false);
    expect(validateGroundTruthItem({ title: 'Paper', expectedDecision: 'BAD' }, 'x').ok).toBe(false);
    const itemRes = validateGroundTruthItem({
      title: 'Clinical Study', abstract: 'Abs', decision: 'yes', year: 2025,
      authors: 'Doe', fullTextExcerpt: 'Full', recordId: 'rec-1', expectedFields: { a: 1 },
      expectedExclusionCodes: ['EC-1'], expectedQaScore: 7.5, rationale: 'Good', reviewerSource: 'TRACK_A',
    }, 'gt-1');
    expect(itemRes.ok).toBe(true);

    expect(validateGroundTruthDataset(null, 'p1', 'd1', '2026-01-01').ok).toBe(false);
    expect(validateGroundTruthDataset({ projectId: 'p2', name: 'D', stage: 'STAGE_1' }, 'p1', 'd1', '2026-01-01').ok).toBe(false);
    expect(validateGroundTruthDataset({ projectId: 'p1', name: '', stage: 'STAGE_1' }, 'p1', 'd1', '2026-01-01').ok).toBe(false);
    expect(validateGroundTruthDataset({ projectId: 'p1', name: 'D', stage: 'BAD' }, 'p1', 'd1', '2026-01-01').ok).toBe(false);
    expect(validateGroundTruthDataset({ projectId: 'p1', name: 'D', stage: 'STAGE_1', items: [null] }, 'p1', 'd1', '2026-01-01').ok).toBe(false);
  });

  it('parses RFC-4180 CSV with quoted commas/newlines and rejects malformed CSV', () => {
    expect(parseGroundTruthCsv('').ok).toBe(false);
    expect(parseGroundTruthCsv('title,decision').ok).toBe(false);
    expect(parseGroundTruthCsv('foo,bar\n1,2').ok).toBe(false);
    expect(parseGroundTruthCsv('title,decision\n,INCLUDE').ok).toBe(false);
    expect(parseGroundTruthCsv('title,decision\nPaper,MAYBE').ok).toBe(false);
    expect(parseGroundTruthCsv('title,decision\nMinimal Paper,INCLUDE').ok).toBe(true);
    expect(parseGroundTruthCsv('title,expectedDecision\nCamel Paper,EXCLUDE').ok).toBe(true);

    const csv = [
      'id,record_id,title,abstract,expected_decision,year,authors,exclusion_codes,qa_score,rationale',
      'i1,r1,"Biomarker ""Alpha"", Trial","Line 1\nLine 2",INCLUDE,2024,"Doe J",,8.0,"Eligible"',
      'i2,r2,"Preclinical Mouse Study","Mouse model",EXCLUDE,2023,"Smith A","EC-1;EC-2",2.0,"Animal study"',
    ].join('\r\n');
    const parsed = parseGroundTruthCsv(csv);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.value).toHaveLength(2);
      expect(parsed.value[0]?.title).toBe('Biomarker "Alpha", Trial');
      expect(parsed.value[0]?.abstract).toContain('Line 2');
      expect(parsed.value[1]?.expectedExclusionCodes).toEqual(['EC-1', 'EC-2']);
    }
  });

  it('parses model outputs (<think>, fenced JSON, fallback) and computes metrics + LCS diff', () => {
    expect(stripThinkBlocks('<think>reasoning</think>\n{"decision":"INCLUDE"}')).toBe('{"decision":"INCLUDE"}');
    expect(extractJsonCandidate('no json here')).toBeNull();
    expect(extractJsonCandidate('{bad json}')).toBeNull();
    expect(extractJsonCandidate('[1,2,3]')).toBeNull();
    expect(extractJsonCandidate('prefix {"decision":"EXCLUDE","primary_exclusion_code":"EC-1"} suffix')).toMatchObject({ decision: 'EXCLUDE' });

    const fenced = parseModelDecisionOutput('<think>hmm</think>\n```json\n{"stage1_decision":"EXCLUDE","exclusion_codes":["EC-2"],"primary_exclusion_code":"EC-1","rationale":"Animal"}\n```');
    expect(fenced).toEqual({ decision: 'EXCLUDE', exclusionCodes: ['EC-1', 'EC-2'], rationale: 'Animal' });
    expect(parseModelDecisionOutput('{"decision":"MAYBE","primary_exclusion_code":"NONE"}').decision).toBe('UNPARSEABLE');
    expect(parseModelDecisionOutput('{"decision":"INCLUDE","rationale":null}').rationale).toBe('');
    expect(parseModelDecisionOutput('Final verdict: INCLUDE').decision).toBe('INCLUDE');
    expect(parseModelDecisionOutput('Final verdict: EXCLUDE').decision).toBe('EXCLUDE');
    expect(parseModelDecisionOutput('INCLUDE or EXCLUDE uncertain').decision).toBe('UNPARSEABLE');

    const preds: PromptLabPredictionItem[] = [
      { itemId: '1', title: 'P1', expectedDecision: 'INCLUDE', predictedDecision: 'INCLUDE', matched: true, errorType: 'NONE', predictedExclusionCodes: [], expectedExclusionCodes: [], modelRationale: '', rawResponsePreview: '', durationMs: 100, costUsd: 0.01 },
      { itemId: '2', title: 'P2', expectedDecision: 'EXCLUDE', predictedDecision: 'EXCLUDE', matched: true, errorType: 'NONE', predictedExclusionCodes: [], expectedExclusionCodes: [], modelRationale: '', rawResponsePreview: '', durationMs: 100, costUsd: 0.01 },
      { itemId: '3', title: 'P3', expectedDecision: 'INCLUDE', predictedDecision: 'EXCLUDE', matched: false, errorType: 'FALSE_NEGATIVE', predictedExclusionCodes: [], expectedExclusionCodes: [], modelRationale: '', rawResponsePreview: '', durationMs: 100, costUsd: 0 },
      { itemId: '4', title: 'P4', expectedDecision: 'EXCLUDE', predictedDecision: 'UNPARSEABLE', matched: false, errorType: 'PARSE_ERROR', predictedExclusionCodes: [], expectedExclusionCodes: [], modelRationale: '', rawResponsePreview: '', durationMs: 50, costUsd: 0 },
    ];
    const metrics = scorePromptLabPredictions(preds);
    expect(metrics.totalItems).toBe(4);
    expect(metrics.evaluatedItems).toBe(3);
    expect(metrics.parseErrors).toBe(1);
    expect(metrics.tp).toBe(1);
    expect(metrics.fn).toBe(1);
    expect(metrics.tn).toBe(1);
    expect(scorePromptLabPredictions([]).accuracy).toBe(0);

    const diff = computePromptLineDiff('line1\nline2', 'line1\nline2b\nline3');
    expect(diff.some((d) => d.type === 'same' && d.text === 'line1')).toBe(true);
    expect(diff.some((d) => d.type === 'removed' && d.text === 'line2')).toBe(true);
    expect(diff.some((d) => d.type === 'added' && d.text === 'line3')).toBe(true);
    expect(computePromptLineDiff('a\nb\nc', 'a').some((d) => d.type === 'removed' && d.text === 'c')).toBe(true);
    expect(computePromptLineDiff('a', 'a\nb').some((d) => d.type === 'added' && d.text === 'b')).toBe(true);
    expect(computePromptLineDiff('line1\nline2', 'inserted\nline1\nline2').some((d) => d.type === 'added' && d.text === 'inserted')).toBe(true);
    const largeA = Array.from({ length: 400 }, (_, i) => `a${i}`).join('\n');
    const largeB = Array.from({ length: 400 }, (_, i) => `b${i}`).join('\n');
    expect(computePromptLineDiff(largeA, largeB).length).toBe(800);
  });

  it('enforces critic config bounds, recall regression guard, target checks, and proposal validation', () => {
    expect(normalizeCriticLoopConfig(null).ok).toBe(true);
    expect(normalizeCriticLoopConfig([]).ok).toBe(false);
    expect(normalizeCriticLoopConfig({ maxIterations: 9 }).ok).toBe(false);
    expect(normalizeCriticLoopConfig({ targetRecall: 1.5 }).ok).toBe(false);
    expect(normalizeCriticLoopConfig({}).ok).toBe(true);
    expect(normalizeCriticLoopConfig({ allowRecallRegression: true }).ok).toBe(true);

    const good = scorePromptLabPredictions([
      { itemId: '1', title: 'P1', expectedDecision: 'INCLUDE', predictedDecision: 'INCLUDE', matched: true, errorType: 'NONE', predictedExclusionCodes: [], expectedExclusionCodes: [], modelRationale: '', rawResponsePreview: '', durationMs: 10, costUsd: 0 },
      { itemId: '2', title: 'P2', expectedDecision: 'EXCLUDE', predictedDecision: 'EXCLUDE', matched: true, errorType: 'NONE', predictedExclusionCodes: [], expectedExclusionCodes: [], modelRationale: '', rawResponsePreview: '', durationMs: 10, costUsd: 0 },
    ]);
    expect(hasReachedCriticTargets(good, DEFAULT_CRITIC_LOOP_CONFIG)).toBe(true);
    expect(hasReachedCriticTargets({ ...good, cohensKappa: null }, { ...DEFAULT_CRITIC_LOOP_CONFIG, targetKappa: 0 })).toBe(true);

    const baseM = { ...good, f1Score: 0.7, recall: 0.9, parseErrors: 1, cohensKappa: 0.5 };
    expect(isCandidateImprovement(baseM, { ...baseM, recall: 0.8 }, DEFAULT_CRITIC_LOOP_CONFIG).improved).toBe(false);
    expect(isCandidateImprovement(baseM, { ...baseM, parseErrors: 0 }, DEFAULT_CRITIC_LOOP_CONFIG).improved).toBe(true);
    expect(isCandidateImprovement(baseM, { ...baseM, f1Score: 0.85 }, DEFAULT_CRITIC_LOOP_CONFIG).improved).toBe(true);
    expect(isCandidateImprovement(baseM, { ...baseM, recall: 0.95 }, DEFAULT_CRITIC_LOOP_CONFIG).improved).toBe(true);
    expect(isCandidateImprovement(baseM, { ...baseM, cohensKappa: 0.99 }, DEFAULT_CRITIC_LOOP_CONFIG).improved).toBe(true);
    expect(isCandidateImprovement({ ...baseM, cohensKappa: null }, { ...baseM, cohensKappa: null }, DEFAULT_CRITIC_LOOP_CONFIG).improved).toBe(false);
    expect(isCandidateImprovement(good, good, DEFAULT_CRITIC_LOOP_CONFIG).improved).toBe(false);

    const meta = buildCriticMetaPrompt({
      stage: 'STAGE_1', currentSystemPrompt: 'Sys', currentUserPrompt: 'Title: {{title}}',
      metrics: { ...baseM, cohensKappa: null },
      failures: [
        { itemId: 'f1', title: 'FailPaper', expectedDecision: 'INCLUDE', predictedDecision: 'EXCLUDE', matched: false, errorType: 'FALSE_NEGATIVE', predictedExclusionCodes: [], expectedExclusionCodes: [], modelRationale: '', rawResponsePreview: '', durationMs: 5, costUsd: 0 },
        { itemId: 'f2', title: 'FailPaper2', expectedDecision: 'EXCLUDE', predictedDecision: 'INCLUDE', matched: false, errorType: 'FALSE_POSITIVE', predictedExclusionCodes: [], expectedExclusionCodes: [], modelRationale: 'Included anyway', rawResponsePreview: '', durationMs: 5, costUsd: 0 },
      ],
      config: DEFAULT_CRITIC_LOOP_CONFIG,
    });
    expect(meta.userPrompt).toContain('FailPaper');

    expect(parseCriticProposalOutput('bad', 'Sys', 'Title: {{title}}').ok).toBe(false);
    expect(parseCriticProposalOutput('{"other":1}', 'Sys', 'Title: {{title}}').ok).toBe(false);
    expect(parseCriticProposalOutput('{"proposed_system_prompt":""}', 'Sys', 'Title: {{title}}').ok).toBe(false);
    expect(parseCriticProposalOutput('{"proposed_system_prompt":"Sys","proposed_user_prompt":"Title: {{title}}"}', 'Sys', 'Title: {{title}}').ok).toBe(false);
    expect(parseCriticProposalOutput('{"proposed_system_prompt":"Sys2","proposed_user_prompt":"No placeholder"}', 'Sys', 'Title: {{title}}').ok).toBe(false);
    expect(parseCriticProposalOutput('{"proposed_system_prompt":"Sys2"}', 'Sys', 'Title: {{title}}').ok).toBe(true);
    const okProp = parseCriticProposalOutput('{"proposed_system_prompt":"Sys2","proposed_user_prompt":"Title: {{title}}","change_summary":"Fixed FN"}', 'Sys', 'Title: {{title}}');
    expect(okProp.ok).toBe(true);
  });
});
