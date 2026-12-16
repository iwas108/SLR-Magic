import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Codebook } from '../protocol/codebook-types';
import {
  DEFAULT_ELIGIBILITY_CRITERIA,
  DEFAULT_QA_THRESHOLDS,
  type ProtocolPrompts,
} from '../protocol/protocol-version';
import {
  bumpSemver,
  createAmendedDraftProtocolVersion,
  createInitialProtocolVersion,
  freezeProtocolVersion,
  updateDraftProtocolVersion,
} from '../protocol/protocol-lifecycle';
import { diffProtocolVersions } from '../protocol/protocol-diff';
import {
  renderCodebookSupplementCsv,
  renderCodebookSupplementMarkdown,
  renderProtocolExportMarkdown,
} from '../protocol/protocol-export';

const repoRoot = path.resolve(__dirname, '../../../');
const codebookV1Json = JSON.parse(
  fs.readFileSync(path.join(repoRoot, 'docs/codebook_v1.json'), 'utf8')
) as Codebook;

const samplePrompts: ProtocolPrompts = {
  stage1: { systemPrompt: 'Stage 1 system', userPrompt: 'Stage 1 user {{paper_title}}' },
  stage2: { systemPrompt: 'Stage 2 system', userPrompt: 'Stage 2 user {{paper_full_text}}' },
  stage3: { systemPrompt: 'Stage 3 system', userPrompt: 'Stage 3 user {{paper_full_text}}' },
  stage4: { systemPrompt: 'Stage 4 header\n{{codebook_rendered}}\nFooter', userPrompt: 'Stage 4 user {{paper_full_text}}' },
};

const sampleStageSettingsSnapshot = {
  stage1: { stageGroup: 'STAGE_1' as const, modelId: 'gemini-3.8-flash', serviceTier: 'flex' as const, thinkingLevel: 'HIGH' as const, maxOutputTokens: 16384, settingsVersionId: 's1-v1', version: 1 },
  stages24: { stageGroup: 'STAGES_2_4' as const, modelId: 'gemini-4-argon', serviceTier: 'flex' as const, thinkingLevel: 'HIGH' as const, maxOutputTokens: 32768, settingsVersionId: 's24-v1', version: 1 },
};

const stage1to3Schemas = {
  stage1: { type: 'object', properties: { EC1: { type: 'string' } } },
  stage2: { type: 'object', properties: { EC4: { type: 'string' } } },
  stage3: { type: 'object', properties: { QA1: { type: 'string' } } },
};

describe('domain/protocol/protocol-lifecycle, diff, and export', () => {
  it('bumps semver major, minor, and patch including fallback parts', () => {
    expect(bumpSemver('1.0.0', 'major')).toBe('2.0.0');
    expect(bumpSemver('1.0.0', 'minor')).toBe('1.1.0');
    expect(bumpSemver('1.0.0', 'patch')).toBe('1.0.1');
    expect(bumpSemver('', 'patch')).toBe('0.0.1');
  });

  it('creates initial protocol, updates draft, freezes, and creates amended draft', () => {
    const badInit = createInitialProtocolVersion({
      id: '01PROTO1',
      projectId: '01PROJ1',
      semver: 'invalid',
      criteria: DEFAULT_ELIGIBILITY_CRITERIA,
      prompts: samplePrompts,
      stage1to3Schemas,
      codebook: codebookV1Json,
      qaThresholds: DEFAULT_QA_THRESHOLDS,
      createdAt: '2026-10-17T10:00:00.000Z',
    });
    expect(badInit.ok).toBe(false);

    const initRes = createInitialProtocolVersion({
      id: '01PROTO1',
      projectId: '01PROJ1',
      criteria: DEFAULT_ELIGIBILITY_CRITERIA,
      prompts: samplePrompts,
      stage1to3Schemas,
      codebook: codebookV1Json,
      qaThresholds: DEFAULT_QA_THRESHOLDS,
      createdAt: '2026-10-17T10:00:00.000Z',
    });
    expect(initRes.ok).toBe(true);
    if (!initRes.ok) return;
    const draft = initRes.value;
    expect(draft.status).toBe('DRAFT');
    expect(draft.semver).toBe('1.0.0');
    expect(draft.contentSha256).toHaveLength(64);

    const badUpdate = updateDraftProtocolVersion(draft, { semver: 'bad' });
    expect(badUpdate.ok).toBe(false);

    const updatedRes = updateDraftProtocolVersion(draft, {
      changeNote: 'Tightened stage 1 prompt',
      prompts: {
        ...samplePrompts,
        stage1: {
          ...samplePrompts.stage1,
          systemPrompt: 'Stage 1 system updated',
          userPrompt: 'Stage 1 user updated',
        },
      },
      qaThresholds: { highMin: 6.5, moderateMin: 4.5 },
    });
    expect(updatedRes.ok).toBe(true);
    if (!updatedRes.ok) return;
    const updatedDraft = updatedRes.value;
    expect(updatedDraft.contentSha256).not.toBe(draft.contentSha256);

    const noopUpdateRes = updateDraftProtocolVersion(updatedDraft, {});
    expect(noopUpdateRes.ok).toBe(true);

    const missingSnapshotFreeze = freezeProtocolVersion(
      updatedDraft,
      '2026-10-17T11:00:00.000Z'
    );
    expect(missingSnapshotFreeze.ok).toBe(false);

    const invalidFrozenAttempt = freezeProtocolVersion(
      { ...updatedDraft, semver: 'invalid' },
      '2026-10-17T11:00:00.000Z',
      sampleStageSettingsSnapshot
    );
    expect(invalidFrozenAttempt.ok).toBe(false);

    const frozenRes = freezeProtocolVersion(
      updatedDraft,
      '2026-10-17T11:00:00.000Z',
      sampleStageSettingsSnapshot
    );
    expect(frozenRes.ok).toBe(true);
    if (!frozenRes.ok) return;
    const frozen = frozenRes.value;
    expect(frozen.status).toBe('FROZEN');
    expect(frozen.frozenAt).toBe('2026-10-17T11:00:00.000Z');
    expect(frozen.codebook.status).toBe('FROZEN');
    expect(frozen.stageSettingsSnapshot).toEqual(sampleStageSettingsSnapshot);

    expect(
      freezeProtocolVersion(frozen, '2026-10-17T11:05:00.000Z').ok
    ).toBe(false);
    expect(
      updateDraftProtocolVersion(frozen, { changeNote: 'Try edit frozen' }).ok
    ).toBe(false);

    expect(
      createAmendedDraftProtocolVersion(frozen, {
        id: '01PROTO2',
        nextVersionNumber: 2,
        changeNote: '   ',
        createdAt: '2026-10-17T12:00:00.000Z',
      }).ok
    ).toBe(false);

    const amendedRes = createAmendedDraftProtocolVersion(frozen, {
      id: '01PROTO2',
      nextVersionNumber: 2,
      changeNote: 'Add new code to domain field',
      createdAt: '2026-10-17T12:00:00.000Z',
    });
    expect(amendedRes.ok).toBe(true);
    if (!amendedRes.ok) return;
    const amended = amendedRes.value;
    expect(amended.status).toBe('DRAFT');
    expect(amended.semver).toBe('1.1.0');
    expect(amended.parentVersionId).toBe(frozen.id);

    // Superseded protocol lifecycle checks (M4.1.9)
    const superseded = { ...draft, status: 'SUPERSEDED' as const };
    expect(updateDraftProtocolVersion(superseded, { changeNote: 'test' }).ok).toBe(false);
    expect(freezeProtocolVersion(superseded, '2026-10-17T12:00:00Z', sampleStageSettingsSnapshot).ok).toBe(false);
    expect(createAmendedDraftProtocolVersion(superseded, { id: '01P3', nextVersionNumber: 3, changeNote: 'note', createdAt: '2026-10-17T12:00:00Z' }).ok).toBe(false);

    // Draft from draft preserves semver (keeps 1.0.0)
    const draftFromDraft = createAmendedDraftProtocolVersion(draft, { id: '01P3', nextVersionNumber: 2, changeNote: 'from draft', createdAt: '2026-10-17T12:00:00Z' });
    expect(draftFromDraft.ok).toBe(true);
    if (draftFromDraft.ok) expect(draftFromDraft.value.semver).toBe('1.0.0');
  });

  it('diffs protocol versions across criteria, prompts, QA thresholds, and codebook fields/codes', () => {
    const baseRes = createInitialProtocolVersion({
      id: '01BASE',
      projectId: '01PROJ1',
      criteria: DEFAULT_ELIGIBILITY_CRITERIA,
      prompts: samplePrompts,
      stage1to3Schemas,
      codebook: codebookV1Json,
      qaThresholds: DEFAULT_QA_THRESHOLDS,
      changeNote: '',
      createdAt: '2026-10-17T10:00:00.000Z',
    });
    expect(baseRes.ok).toBe(true);
    if (!baseRes.ok) return;
    const base = baseRes.value;

    const sameDiff = diffProtocolVersions(base, base);
    expect(sameDiff.identical).toBe(true);
    expect(sameDiff.changes).toHaveLength(0);

    const modifiedCriteria = [
      { ...DEFAULT_ELIGIBILITY_CRITERIA[0]!, title: 'Modified EC-1' },
      ...DEFAULT_ELIGIBILITY_CRITERIA.slice(2),
      {
        code: 'EC-10',
        stage: 'STAGE_2_FT' as const,
        title: 'Added criterion',
        excludeIf: 'Added rule',
      },
    ];

    const firstField = codebookV1Json.fields[0]!;
    const secondField = codebookV1Json.fields[1]!;
    const itemListField = codebookV1Json.fields[2]!;
    const fourthField = codebookV1Json.fields[3]!;
    const modifiedCodebook: Codebook = {
      ...codebookV1Json,
      fields: [
        {
          ...firstField,
          codes: [
            ...(firstField.codes ?? []),
            { code: 'NEW_CODE', label: 'New', definition: 'Def' },
          ],
        },
        {
          ...secondField,
          codes: (secondField.codes ?? []).slice(1),
        },
        {
          ...itemListField,
          question: 'Updated item list question?',
        },
        {
          ...fourthField,
          question: 'Updated choice question only?',
        },
        {
          id: 'added_field',
          section: 'F. Data exchange',
          rq: 'RQ3',
          type: 'single_choice',
          question: 'Added field?',
          codes: [{ code: 'YES', label: 'Yes', definition: 'Def' }],
        },
      ],
    };

    const targetRes = updateDraftProtocolVersion(base, {
      semver: '1.1.0',
      criteria: modifiedCriteria,
      prompts: {
        ...samplePrompts,
        stage1: {
          systemPrompt: 'Changed sys',
          userPrompt: 'Changed user',
        },
      },
      qaThresholds: { highMin: 6.5, moderateMin: 4.5 },
      codebook: modifiedCodebook,
    });
    expect(targetRes.ok).toBe(true);
    if (!targetRes.ok) return;
    const target = targetRes.value;

    const diff = diffProtocolVersions(base, target);
    expect(diff.identical).toBe(false);
    expect(diff.changes.some((c) => c.target === 'EC-1' && c.changeType === 'MODIFIED')).toBe(true);
    expect(diff.changes.some((c) => c.target === 'EC-2' && c.changeType === 'REMOVED')).toBe(true);
    expect(diff.changes.some((c) => c.target === 'EC-10' && c.changeType === 'ADDED')).toBe(true);
    expect(diff.changes.some((c) => c.target === 'stage1.systemPrompt')).toBe(true);
    expect(diff.changes.some((c) => c.target === 'stage1.userPrompt')).toBe(true);
    expect(diff.changes.some((c) => c.section === 'qa_thresholds')).toBe(true);
    expect(diff.changes.some((c) => c.target === firstField.id && c.summary.includes('NEW_CODE'))).toBe(true);
    expect(diff.changes.some((c) => c.target === secondField.id && c.changeType === 'MODIFIED')).toBe(true);
    expect(diff.changes.some((c) => c.target === codebookV1Json.fields[4]!.id && c.changeType === 'REMOVED')).toBe(true);
    expect(diff.changes.some((c) => c.target === 'added_field' && c.changeType === 'ADDED')).toBe(true);

    const csv = renderCodebookSupplementCsv(codebookV1Json);
    expect(csv).toContain('field,section,rq,type,question,code,label,definition,decision_rules');
    expect(csv).toContain('AGRI_CEA');

    const md = renderCodebookSupplementMarkdown(codebookV1Json);
    expect(md).toContain('| Field | Section | RQ | Type | Question | Code | Label | Definition | Decision rules |');

    const protoMdFrozen = renderProtocolExportMarkdown({
      ...target,
      frozenAt: '2026-10-17T12:00:00.000Z',
      changeNote: '',
    });
    expect(protoMdFrozen).toContain('# Protocol Package — v1.1.0');
    expect(protoMdFrozen).toContain('2026-10-17T12:00:00.000Z');

    const protoMdDraft = renderProtocolExportMarkdown(base);
    expect(protoMdDraft).toContain('Not frozen');
  });
});
