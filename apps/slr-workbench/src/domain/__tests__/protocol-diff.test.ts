import { describe, expect, it } from 'vitest';
import type { Codebook } from '../protocol/codebook-types';
import {
  diffFindsChangesForStage,
  diffProtocolVersions,
  formatStageInheritanceSummary,
} from '../protocol/protocol-diff';
import type { ProtocolVersion } from '../protocol/protocol-version';

function makeMockCodebook(): Codebook {
  return {
    codebook_id: 'cb1',
    version: '1.0.0',
    unit_of_analysis: 'study',
    global_rules: [],
    fields: [{ id: 'field1', section: 'Section 1', rq: 'RQ1', type: 'single_choice', question: 'Field 1 question', codes: [{ code: 'A', label: 'A', definition: 'Def A' }] }],
    content_sha256: 'sha1',
  };
}

function makeMockVersion(
  id: string,
  semver: string,
  parentId: string | null = null,
  options?: { stage1SysPrompt?: string; stage2SysPrompt?: string; codebook?: Codebook }
): ProtocolVersion {
  return {
    id,
    projectId: 'p1',
    versionNumber: 1,
    semver,
    status: 'FROZEN',
    parentVersionId: parentId,
    changeNote: 'Initial or amendment',
    prompts: {
      stage1: { systemPrompt: options?.stage1SysPrompt ?? 'Stage 1 system prompt', userPrompt: 'Stage 1 user prompt' },
      stage2: { systemPrompt: options?.stage2SysPrompt ?? 'Stage 2 system prompt', userPrompt: 'Stage 2 user prompt' },
      stage3: { systemPrompt: 'Stage 3 system prompt', userPrompt: 'Stage 3 user prompt' },
      stage4: { systemPrompt: 'Stage 4 system prompt', userPrompt: 'Stage 4 user prompt' },
    },
    schemas: {
      stage1: { type: 'object' },
      stage2: { type: 'object' },
      stage3: { type: 'object' },
      stage4: { type: 'object', properties: { evidence: {}, fields: { type: 'object', properties: {}, required: [] } }, required: ['evidence', 'fields'] },
    },
    stageSettingsSnapshot: null,
    codebook: options?.codebook ?? makeMockCodebook(),
    criteria: [],
    qaThresholds: { highMin: 8, moderateMin: 5 },
    contentSha256: `sha_${id}`,
    frozenAt: '2026-10-31T00:00:00Z',
    createdAt: '2026-10-31T00:00:00Z',
  };
}

describe('protocol-diff domain module and diffFindsChangesForStage', () => {
  it('detects changes accurately across all four screening stages', () => {
    const base = makeMockVersion('vBase', '1.1.0');
    const targetSame = makeMockVersion('vSame', '1.2.0');
    const diffSame = diffProtocolVersions(base, targetSame);

    expect(diffFindsChangesForStage(diffSame, 'STAGE_1')).toBe(false);
    expect(diffFindsChangesForStage(diffSame, 'STAGE_2')).toBe(false);
    expect(diffFindsChangesForStage(diffSame, 'STAGE_3')).toBe(false);
    expect(diffFindsChangesForStage(diffSame, 'STAGE_4')).toBe(false);

    // Stage 1 prompt change
    const targetS1 = makeMockVersion('vS1', '1.2.0', 'vBase', { stage1SysPrompt: 'New S1 sys' });
    const diffS1 = diffProtocolVersions(base, targetS1);
    expect(diffFindsChangesForStage(diffS1, 'STAGE_1')).toBe(true);
    expect(diffFindsChangesForStage(diffS1, 'STAGE_2')).toBe(false);

    // Stage 2 prompt change
    const targetS2 = makeMockVersion('vS2', '1.2.0', 'vBase', { stage2SysPrompt: 'New S2 sys' });
    const diffS2 = diffProtocolVersions(base, targetS2);
    expect(diffFindsChangesForStage(diffS2, 'STAGE_2')).toBe(true);
    expect(diffFindsChangesForStage(diffS2, 'STAGE_1')).toBe(false);

    // Stage 3 QA threshold change
    const targetS3 = {
      ...base,
      id: 'vS3',
      semver: '1.2.0',
      qaThresholds: { highMin: 9, moderateMin: 6 },
    };
    const diffS3 = diffProtocolVersions(base, targetS3);
    expect(diffFindsChangesForStage(diffS3, 'STAGE_3')).toBe(true);

    // Stage 4 codebook change
    const targetS4 = makeMockVersion('vS4', '1.2.0', 'vBase', {
      codebook: { ...makeMockCodebook(), fields: [] },
    });
    const diffS4 = diffProtocolVersions(base, targetS4);
    expect(diffFindsChangesForStage(diffS4, 'STAGE_4')).toBe(true);

    // Stage 1 user prompt change
    const targetS1User = {
      ...base,
      prompts: {
        ...base.prompts,
        stage1: { ...base.prompts.stage1, userPrompt: 'New S1 user prompt' },
      },
    };
    const diffS1User = diffProtocolVersions(base, targetS1User);
    expect(diffFindsChangesForStage(diffS1User, 'STAGE_1')).toBe(true);

    // Stage 4 codebook change with added field and modified code delta
    const targetS4Detailed = makeMockVersion('vS4Detailed', '1.2.0', 'vBase', {
      codebook: {
        ...makeMockCodebook(),
        fields: [
          {
            id: 'field1',
            section: 'Section 1',
            rq: 'RQ1',
            type: 'single_choice',
            question: 'Field 1 question',
            codes: [{ code: 'B', label: 'B', definition: 'Def B' }],
          },
          {
            id: 'field2',
            section: 'Section 2',
            rq: 'RQ2',
            type: 'measurement',
            question: 'Field 2 question',
          },
        ],
      },
    });
    const diffS4Detailed = diffProtocolVersions(base, targetS4Detailed);
    expect(diffFindsChangesForStage(diffS4Detailed, 'STAGE_4')).toBe(true);

    // Criteria added, modified, removed
    const baseWithCrit = {
      ...base,
      criteria: [
        {
          code: 'C1',
          title: 'Crit 1',
          description: 'Desc 1',
          kind: 'INCLUSION' as const,
          stage: 'STAGE_1_TA' as const,
          excludeIf: 'no',
        },
      ],
    };
    const targetCritRemoved = { ...baseWithCrit, id: 'vCritRem', criteria: [] };
    const diffCritRem = diffProtocolVersions(baseWithCrit, targetCritRemoved);
    expect(diffFindsChangesForStage(diffCritRem, 'STAGE_1')).toBe(true);

    // Criterion added
    const targetCritAdded = {
      ...base,
      id: 'vCritAdd',
      criteria: [
        {
          code: 'C2',
          title: 'Crit 2',
          description: 'Desc 2',
          kind: 'INCLUSION' as const,
          stage: 'STAGE_1_TA' as const,
          excludeIf: 'no',
        },
      ],
    };
    const diffCritAdd = diffProtocolVersions(base, targetCritAdded);
    expect(diffFindsChangesForStage(diffCritAdd, 'STAGE_1')).toBe(true);
    expect(diffFindsChangesForStage(diffCritAdd, 'STAGE_2')).toBe(true);

    const targetCritMod = {
      ...baseWithCrit,
      id: 'vCritMod',
      criteria: [
        {
          code: 'C1',
          title: 'Modified Crit 1',
          description: 'Desc 1',
          kind: 'INCLUSION' as const,
          stage: 'STAGE_1_TA' as const,
          excludeIf: 'no',
        },
      ],
    };
    const diffCritMod = diffProtocolVersions(baseWithCrit, targetCritMod);
    expect(diffFindsChangesForStage(diffCritMod, 'STAGE_1')).toBe(true);

    // Codebook field modified with only added codes or only removed codes
    const targetCBAddedCodesOnly = makeMockVersion('vCBAdd', '1.2.0', 'vBase', {
      codebook: {
        ...makeMockCodebook(),
        fields: [
          {
            ...makeMockCodebook().fields[0]!,
            codes: [
              { code: 'A', label: 'A', definition: 'Def A' },
              { code: 'B', label: 'B', definition: 'Def B' },
            ],
          },
        ],
      },
    });
    const diffCBAdd = diffProtocolVersions(base, targetCBAddedCodesOnly);
    expect(diffFindsChangesForStage(diffCBAdd, 'STAGE_4')).toBe(true);

    const targetCBRemovedCodesOnly = makeMockVersion('vCBRem', '1.2.0', 'vBase', {
      codebook: { ...makeMockCodebook(), fields: [{ ...makeMockCodebook().fields[0]!, codes: [] }] },
    });
    const diffCBRem = diffProtocolVersions(base, targetCBRemovedCodesOnly);
    expect(diffFindsChangesForStage(diffCBRem, 'STAGE_4')).toBe(true);

    // Field without codes property modified (covers nullish coalescing branch)
    const baseWithTxt = makeMockVersion('vTxt1', '1.1.0', null, {
      codebook: { ...makeMockCodebook(), fields: [{ id: 'txt1', section: 'S', rq: 'RQ', type: 'measurement', question: 'Q1' }] },
    });
    const targetWithTxt = makeMockVersion('vTxt2', '1.2.0', 'vTxt1', {
      codebook: { ...makeMockCodebook(), fields: [{ id: 'txt1', section: 'S', rq: 'RQ', type: 'measurement', question: 'Q2' }] },
    });
    const diffTxt = diffProtocolVersions(baseWithTxt, targetWithTxt);
    expect(diffFindsChangesForStage(diffTxt, 'STAGE_4')).toBe(true);

    // Codebook field modified without code delta (question only)
    const targetCBQuestionOnly = makeMockVersion('vCBQ', '1.2.0', 'vBase', {
      codebook: { ...makeMockCodebook(), fields: [{ ...makeMockCodebook().fields[0]!, question: 'Updated question only' }] },
    });
    const diffCBQ = diffProtocolVersions(base, targetCBQuestionOnly);
    expect(diffFindsChangesForStage(diffCBQ, 'STAGE_4')).toBe(true);
    expect(diffFindsChangesForStage(diffCritRem, 'STAGE_3')).toBe(false);
    expect(diffFindsChangesForStage(diffCritRem, 'STAGE_4')).toBe(false);
  });

  it('formatStageInheritanceSummary formats inherited, changed, and warning states', () => {
    const parent = makeMockVersion('vParent', '1.1.0');

    // Case 1: Identical draft
    const identicalDraft = makeMockVersion('vDraft1', '1.2.0', 'vParent');
    const summaryIdentical = formatStageInheritanceSummary(identicalDraft, parent);
    expect(summaryIdentical).toContain('Pre-freeze stage inheritance summary (against parent v1.1.0):');
    expect(summaryIdentical).toContain('• Stage 1: inherited (identical)');
    expect(summaryIdentical).toContain('• Stage 2: inherited (identical)');
    expect(summaryIdentical).toContain('• Stage 3: inherited (identical)');
    expect(summaryIdentical).toContain('• Stage 4: inherited (identical)');

    // Case 2: Only Stage 2 prompt changed
    const draftStage2Edit = makeMockVersion('vDraft2', '1.2.0', 'vParent', {
      stage2SysPrompt: 'New edited Stage 2 prompt',
    });
    const summaryStage2 = formatStageInheritanceSummary(draftStage2Edit, parent);
    expect(summaryStage2).toContain('• Stage 1: inherited (identical)');
    expect(summaryStage2).toContain('• Stage 2: own (changed: system prompt)');
    expect(summaryStage2).toContain('• Stage 3: inherited (identical)');
    expect(summaryStage2).toContain('• Stage 4: inherited (identical)');

    // Case 3: Stage 4 codebook changed
    const draftStage4Edit = makeMockVersion('vDraft4', '1.2.0', 'vParent', {
      codebook: { ...makeMockCodebook(), fields: [] },
    });
    const summaryStage4 = formatStageInheritanceSummary(draftStage4Edit, parent);
    expect(summaryStage4).toContain('• Stage 4: own (changed: codebook)');

    // Case 4: Fingerprint differs (schema modified) but diff detects no change for that stage
    const draftWarning = {
      ...parent,
      id: 'vDraftWarn',
      semver: '1.2.0',
      parentVersionId: 'vParent',
      schemas: {
        ...parent.schemas,
        stage1: { type: 'object', properties: { extraField: { type: 'string' } } },
      },
    };
    const summaryWarning = formatStageInheritanceSummary(draftWarning, parent);
    expect(summaryWarning).toContain(
      '• Stage 1: own (warning: fingerprint differs from parent but Diff & Export detects no changes)'
    );
  });
});
