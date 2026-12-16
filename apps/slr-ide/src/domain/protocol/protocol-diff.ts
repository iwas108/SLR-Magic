import { canonicalJsonStringify } from '../shared/sha256';
import {
  areStageSettingsEqualByValue,
  compareStageChanges,
  computeProtocolStageLineage,
  getSettingsForStage,
  SCREENING_STAGES,
  type ScreeningStage,
} from './protocol-lineage';
import type { ProtocolPrompts, ProtocolVersion } from './protocol-version';

export interface ProtocolDiffChange {
  readonly section: 'criteria' | 'prompts' | 'qa_thresholds' | 'codebook' | 'stage_settings';
  readonly target: string;
  readonly changeType: 'ADDED' | 'REMOVED' | 'MODIFIED';
  readonly summary: string;
}

export interface ProtocolDiffResult {
  readonly baseVersionId: string;
  readonly baseSemver: string;
  readonly baseSha256: string;
  readonly targetVersionId: string;
  readonly targetSemver: string;
  readonly targetSha256: string;
  readonly identical: boolean;
  readonly changes: ReadonlyArray<ProtocolDiffChange>;
}

export function diffProtocolVersions(
  base: ProtocolVersion,
  target: ProtocolVersion
): ProtocolDiffResult {
  const changes: ProtocolDiffChange[] = [];

  const baseCriteriaMap = new Map(base.criteria.map((c) => [c.code, c]));
  const targetCriteriaMap = new Map(target.criteria.map((c) => [c.code, c]));

  for (const [code, baseC] of baseCriteriaMap.entries()) {
    const targetC = targetCriteriaMap.get(code);
    if (!targetC) {
      changes.push({
        section: 'criteria',
        target: code,
        changeType: 'REMOVED',
        summary: `Removed criterion ${code} (${baseC.title}).`,
      });
    } else if (
      canonicalJsonStringify(baseC) !== canonicalJsonStringify(targetC)
    ) {
      changes.push({
        section: 'criteria',
        target: code,
        changeType: 'MODIFIED',
        summary: `Modified criterion ${code} (${targetC.title}).`,
      });
    }
  }
  for (const [code, targetC] of targetCriteriaMap.entries()) {
    if (!baseCriteriaMap.has(code)) {
      changes.push({
        section: 'criteria',
        target: code,
        changeType: 'ADDED',
        summary: `Added criterion ${code} (${targetC.title}).`,
      });
    }
  }

  const stages: ReadonlyArray<keyof ProtocolPrompts> = [
    'stage1',
    'stage2',
    'stage3',
    'stage4',
  ];
  for (const stage of stages) {
    const bStage = base.prompts[stage];
    const tStage = target.prompts[stage];
    if (bStage.systemPrompt !== tStage.systemPrompt) {
      changes.push({
        section: 'prompts',
        target: `${stage}.systemPrompt`,
        changeType: 'MODIFIED',
        summary: `Updated ${stage} system prompt (${bStage.systemPrompt.length} -> ${tStage.systemPrompt.length} chars).`,
      });
    }
    if (bStage.userPrompt !== tStage.userPrompt) {
      changes.push({
        section: 'prompts',
        target: `${stage}.userPrompt`,
        changeType: 'MODIFIED',
        summary: `Updated ${stage} user prompt (${bStage.userPrompt.length} -> ${tStage.userPrompt.length} chars).`,
      });
    }
  }

  if (
    base.qaThresholds.highMin !== target.qaThresholds.highMin ||
    base.qaThresholds.moderateMin !== target.qaThresholds.moderateMin
  ) {
    changes.push({
      section: 'qa_thresholds',
      target: 'qaThresholds',
      changeType: 'MODIFIED',
      summary: `Updated Stage 3 QA thresholds (High >= ${base.qaThresholds.highMin} -> ${target.qaThresholds.highMin}; Moderate >= ${base.qaThresholds.moderateMin} -> ${target.qaThresholds.moderateMin}).`,
    });
  }

  const baseFieldsMap = new Map(base.codebook.fields.map((f) => [f.id, f]));
  const targetFieldsMap = new Map(target.codebook.fields.map((f) => [f.id, f]));

  for (const [fieldId, baseField] of baseFieldsMap.entries()) {
    const targetField = targetFieldsMap.get(fieldId);
    if (!targetField) {
      changes.push({
        section: 'codebook',
        target: fieldId,
        changeType: 'REMOVED',
        summary: `Removed codebook field "${fieldId}".`,
      });
    } else if (
      canonicalJsonStringify(baseField) !== canonicalJsonStringify(targetField)
    ) {
      const baseCodeSet = new Set((baseField.codes ?? []).map((c) => c.code));
      const targetCodeSet = new Set(
        (targetField.codes ?? []).map((c) => c.code)
      );
      const addedCodes = [...targetCodeSet].filter((c) => !baseCodeSet.has(c));
      const removedCodes = [...baseCodeSet].filter(
        (c) => !targetCodeSet.has(c)
      );
      const codeDelta =
        addedCodes.length > 0 || removedCodes.length > 0
          ? ` (added codes: [${addedCodes.join(', ') || 'none'}]; removed codes: [${removedCodes.join(', ') || 'none'}])`
          : '';
      changes.push({
        section: 'codebook',
        target: fieldId,
        changeType: 'MODIFIED',
        summary: `Modified codebook field "${fieldId}"${codeDelta}.`,
      });
    }
  }

  for (const [fieldId] of targetFieldsMap.entries()) {
    if (!baseFieldsMap.has(fieldId)) {
      changes.push({
        section: 'codebook',
        target: fieldId,
        changeType: 'ADDED',
        summary: `Added codebook field "${fieldId}".`,
      });
    }
  }

  for (const stg of SCREENING_STAGES) {
    const bSet = getSettingsForStage(base.stageSettingsSnapshot, stg);
    const tSet = getSettingsForStage(target.stageSettingsSnapshot, stg);
    if (!areStageSettingsEqualByValue(bSet, tSet)) {
      changes.push({
        section: 'stage_settings',
        target: `${stg}.settings`,
        changeType: !bSet ? 'ADDED' : !tSet ? 'REMOVED' : 'MODIFIED',
        summary: `Updated ${stg} settings (model: ${tSet?.modelId ?? 'none'}, tokens: ${tSet?.maxOutputTokens ?? 'none'}, stream: ${Boolean(tSet?.stream)}).`,
      });
    }
  }

  return {
    baseVersionId: base.id,
    baseSemver: base.semver,
    baseSha256: base.contentSha256,
    targetVersionId: target.id,
    targetSemver: target.semver,
    targetSha256: target.contentSha256,
    identical:
      changes.length === 0 && base.contentSha256 === target.contentSha256,
    changes,
  };
}

export function diffFindsChangesForStage(
  diff: ProtocolDiffResult,
  stage: ScreeningStage
): boolean {
  const stagePromptKey =
    stage === 'STAGE_1'
      ? 'stage1.'
      : stage === 'STAGE_2'
        ? 'stage2.'
        : stage === 'STAGE_3'
          ? 'stage3.'
          : 'stage4.';

  return diff.changes.some((ch) => {
    if (ch.section === 'prompts' && ch.target.startsWith(stagePromptKey)) {
      return true;
    }
    if (ch.section === 'stage_settings' && ch.target.startsWith(stage)) {
      return true;
    }
    if (stage === 'STAGE_3' && ch.section === 'qa_thresholds') {
      return true;
    }
    if (stage === 'STAGE_4' && ch.section === 'codebook') {
      return true;
    }
    if (
      (stage === 'STAGE_1' || stage === 'STAGE_2') &&
      ch.section === 'criteria'
    ) {
      return true;
    }
    return false;
  });
}

export function formatStageInheritanceSummary(
  version: ProtocolVersion,
  parent: ProtocolVersion
): string {
  const diff = diffProtocolVersions(parent, version);
  const lineage = computeProtocolStageLineage(version, parent);
  const lines = SCREENING_STAGES.map((stage) => {
    const label =
      stage === 'STAGE_1'
        ? 'Stage 1'
        : stage === 'STAGE_2'
          ? 'Stage 2'
          : stage === 'STAGE_3'
            ? 'Stage 3'
            : 'Stage 4';
    const entry = lineage[stage];
    const hasDiffChange = diffFindsChangesForStage(diff, stage);
    let summary: string;
    if (entry.status === 'inherited') {
      summary = 'inherited (identical)';
    } else if (!hasDiffChange) {
      summary =
        'own (warning: fingerprint differs from parent but Diff & Export detects no changes)';
    } else {
      const changes = compareStageChanges(version, parent, stage);
      summary = `own (changed: ${changes.join(', ')})`;
    }
    return `• ${label}: ${summary}`;
  });
  return `Pre-freeze stage inheritance summary (against parent v${parent.semver}):\n${lines.join('\n')}`;
}
