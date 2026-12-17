import { describe, expect, it } from 'vitest';
import type { Codebook } from '../protocol/codebook-types';
import {
  areStageSettingsEqualByValue,
  compareStageChanges,
  computeProtocolStageFingerprints,
  computeProtocolStageLineage,
  computeStageContentFingerprint,
  computeStageFingerprint,
  normalizeCodebookForHash,
  resolveStageSource,
} from '../protocol/protocol-lineage';
import type { ProtocolVersion } from '../protocol/protocol-version';

function makeMockCodebook(hash = 'cb_hash_1'): Codebook {
  return {
    codebook_id: 'cb1',
    version: '1.0.0',
    unit_of_analysis: 'study',
    global_rules: [],
    fields: [{ id: 'field1', section: 'Section 1', rq: 'RQ1', type: 'single_choice', question: 'Field 1 question', codes: [{ code: 'A', label: 'A', definition: 'Def A' }] }],
    content_sha256: hash,
  };
}

function makeMockVersion(
  id: string,
  semver: string,
  parentId: string | null = null,
  options?: {
    stage1SysPrompt?: string;
    stage2SysPrompt?: string;
    stage3SysPrompt?: string;
    stage4SysPrompt?: string;
    stage2UserPrompt?: string;
    stage2Schema?: Record<string, unknown>;
    stage2SettingsModel?: string;
    codebook?: Codebook;
  }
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
      stage2: { systemPrompt: options?.stage2SysPrompt ?? 'Stage 2 system prompt', userPrompt: options?.stage2UserPrompt ?? 'Stage 2 user prompt' },
      stage3: { systemPrompt: options?.stage3SysPrompt ?? 'Stage 3 system prompt', userPrompt: 'Stage 3 user prompt' },
      stage4: { systemPrompt: options?.stage4SysPrompt ?? 'Stage 4 system prompt', userPrompt: 'Stage 4 user prompt' },
    },
    schemas: {
      stage1: { type: 'object', properties: { decision: { type: 'string' } } },
      stage2: options?.stage2Schema ?? { type: 'object', properties: { decision: { type: 'string' } } },
      stage3: { type: 'object', properties: { decision: { type: 'string' } } },
      stage4: { type: 'object', properties: { evidence: {}, fields: { type: 'object', properties: {}, required: [] } }, required: ['evidence', 'fields'] },
    },
    stageSettingsSnapshot: {
      stage1: {
        stageGroup: 'STAGE_1',
        modelId: 'gemini-2.5-flash',
        serviceTier: 'standard',
        thinkingLevel: 'LOW',
        maxOutputTokens: 2048,
        settingsVersionId: 's1',
        version: 1,
      },
      stages24: {
        stageGroup: 'STAGES_2_4',
        modelId: options?.stage2SettingsModel ?? 'gemini-2.5-pro',
        serviceTier: 'standard',
        thinkingLevel: 'HIGH',
        maxOutputTokens: 8192,
        settingsVersionId: 's2',
        version: 1,
      },
    },
    codebook: options?.codebook ?? makeMockCodebook(),
    criteria: [],
    qaThresholds: { highMin: 8, moderateMin: 5 },
    contentSha256: 'mock_content_sha256',
    frozenAt: '2026-10-31T00:00:00Z',
    createdAt: '2026-10-31T00:00:00Z',
  };
}

describe('protocol lineage domain module', () => {
  it('normalizes codebook canonically across version, status, timestamps, string vs object, CRLF, and undefined fields', () => {
    // 1. Version and status differences (e.g. v1.1.0 frozen vs v1.2.0 draft)
    const cbFrozen: Codebook = {
      ...makeMockCodebook('sha_frozen'),
      version: '1.1.0',
      status: 'FROZEN',
      created_at: '2026-10-31T10:00:00Z',
    };
    const cbDraft: Codebook = {
      ...makeMockCodebook('sha_draft'),
      version: '1.2.0',
      status: 'DRAFT',
    };
    const normFrozen = normalizeCodebookForHash(cbFrozen);
    const normDraft = normalizeCodebookForHash(cbDraft);
    expect(normFrozen).toEqual(normDraft);

    const fpFrozen = computeStageFingerprint({
      stage: 'STAGE_4',
      prompt: { systemPrompt: 'Sys\r\nPrompt', userPrompt: 'User' },
      schema: { type: 'object' },
      settings: null,
      codebook: cbFrozen,
    });
    const fpDraft = computeStageFingerprint({
      stage: 'STAGE_4',
      prompt: { systemPrompt: 'Sys\nPrompt', userPrompt: 'User' },
      schema: { type: 'object' },
      settings: null,
      codebook: cbDraft,
    });
    expect(fpFrozen).toBe(fpDraft);

    // 2. String JSON vs object
    const fpString = computeStageFingerprint({
      stage: 'STAGE_4',
      prompt: { systemPrompt: 'Sys\nPrompt', userPrompt: 'User' },
      schema: { type: 'object' },
      settings: null,
      codebook: JSON.stringify(cbDraft) as unknown as Codebook,
    });
    expect(fpString).toBe(fpDraft);

    // 3. Null or empty codebook fallback
    expect(normalizeCodebookForHash(null)).toEqual({});
    expect(normalizeCodebookForHash(undefined)).toEqual({});
  });

  it('unlinks legacy versions v1.0.0 and v1.1.0 even if parent is provided', () => {
    const v100 = makeMockVersion('v100', '1.0.0');
    const v110 = makeMockVersion('v110', '1.1.0', 'v100');

    const lineage100 = computeProtocolStageLineage(v100, null);
    expect(lineage100.STAGE_1.status).toBe('own');
    expect(lineage100.STAGE_2.status).toBe('own');
    expect(lineage100.STAGE_1.sourceVersionId).toBe('v100');

    // Reviewer Mandate 1: v1.1.0 must never infer parent or resolve Stage 2 to v1.0.0
    const lineage110 = computeProtocolStageLineage(v110, v100);
    expect(lineage110.STAGE_1.status).toBe('own');
    expect(lineage110.STAGE_2.status).toBe('own');
    expect(lineage110.STAGE_1.sourceVersionId).toBe('v110');
    expect(lineage110.STAGE_2.sourceVersionId).toBe('v110');
  });

  it('inherits unchanged stages and marks changed stages as own with precise change notes', () => {
    const v110 = makeMockVersion('v110', '1.1.0');
    const v110Fp = computeProtocolStageFingerprints(v110);
    const v110WithFp = { ...v110, stageFingerprints: v110Fp };

    // v1.2.0 modifies only Stage 2 system prompt
    const v120 = makeMockVersion('v120', '1.2.0', 'v110', {
      stage2SysPrompt: 'Stage 2 NEW system prompt for v1.2.0',
    });
    const lineage120 = computeProtocolStageLineage(v120, v110WithFp);

    expect(lineage120.STAGE_1.status).toBe('inherited');
    expect(lineage120.STAGE_1.sourceVersionId).toBe('v110');
    expect(lineage120.STAGE_1.sourceSemver).toBe('1.1.0');

    expect(lineage120.STAGE_2.status).toBe('own');
    expect(lineage120.STAGE_2.sourceVersionId).toBe('v120');
    expect(lineage120.STAGE_2.sourceSemver).toBe('1.2.0');
    expect(lineage120.STAGE_2.reason).toContain('system prompt');

    expect(lineage120.STAGE_3.status).toBe('inherited');
    expect(lineage120.STAGE_4.status).toBe('inherited');
  });

  it('tracks transitive inheritance chain (v1.3.0 inheriting Stage 1 from v1.1.0 through v1.2.0)', () => {
    const v120 = {
      ...makeMockVersion('v120', '1.2.0', 'v110', { stage2SysPrompt: 'New S2' }),
      stageInheritance: {
        STAGE_1: { status: 'inherited' as const, sourceVersionId: 'v110', sourceSemver: '1.1.0', parentFingerprint: 'fp1', reason: 'inherited' },
        STAGE_2: { status: 'own' as const, sourceVersionId: 'v120', sourceSemver: '1.2.0', parentFingerprint: 'fp2', reason: 'own' },
        STAGE_3: { status: 'inherited' as const, sourceVersionId: 'v110', sourceSemver: '1.1.0', parentFingerprint: 'fp3', reason: 'inherited' },
        STAGE_4: { status: 'inherited' as const, sourceVersionId: 'v110', sourceSemver: '1.1.0', parentFingerprint: 'fp4', reason: 'inherited' },
      },
    };

    // v1.3.0 changes Stage 3, leaves Stage 1 untouched
    const v130 = makeMockVersion('v130', '1.3.0', 'v120', { stage3SysPrompt: 'New S3' });
    const lineage130 = computeProtocolStageLineage(v130, v120);

    expect(lineage130.STAGE_1.status).toBe('inherited');
    expect(lineage130.STAGE_1.sourceVersionId).toBe('v110'); // Points back to v1.1.0 root
    expect(lineage130.STAGE_1.sourceSemver).toBe('1.1.0');
  });

  it('detects changes across all attributes: user prompt, schema, settings, and codebook', () => {
    const parent = makeMockVersion('vp', '1.2.0');

    // User prompt change
    const vUserPrompt = makeMockVersion('v1', '1.3.0', 'vp', { stage2UserPrompt: 'Different user prompt' });
    expect(compareStageChanges(vUserPrompt, parent, 'STAGE_2')).toContain('user prompt');

    // Stage 1 and Stage 3 changes
    const vStage1 = makeMockVersion('vS1', '1.3.0', 'vp', { stage1SysPrompt: 'Different S1 sys' });
    expect(compareStageChanges(vStage1, parent, 'STAGE_1')).toContain('system prompt');
    const vStage3 = makeMockVersion('vS3', '1.3.0', 'vp', { stage3SysPrompt: 'Different S3 sys' });
    expect(compareStageChanges(vStage3, parent, 'STAGE_3')).toContain('system prompt');
    expect(compareStageChanges(parent, parent, 'STAGE_1')).toEqual([]);

    // Null stageSettingsSnapshot & settings value equality across hash schemes
    const vNullSettings = { ...makeMockVersion('vNull', '1.3.0', 'vp'), stageSettingsSnapshot: null };
    const fps = computeProtocolStageFingerprints(vNullSettings);
    expect(fps.STAGE_1).toBeDefined();
    expect(areStageSettingsEqualByValue(null, null)).toBe(true);
    expect(areStageSettingsEqualByValue(parent.stageSettingsSnapshot!.stage1, null)).toBe(false);
    expect(
      areStageSettingsEqualByValue(parent.stageSettingsSnapshot!.stage1, {
        ...parent.stageSettingsSnapshot!.stage1,
        settingsVersionId: 'different-id',
        version: 99,
        stream: false,
      })
    ).toBe(true);
    expect(
      computeStageContentFingerprint({
        stage: 'STAGE_4',
        prompt: parent.prompts.stage4,
        schema: parent.schemas.stage4,
      })
    ).toBeDefined();

    // Schema change
    const vSchema = makeMockVersion('v2', '1.3.0', 'vp', { stage2Schema: { type: 'object', required: ['x'] } });
    expect(compareStageChanges(vSchema, parent, 'STAGE_2')).toContain('schema');

    // Settings change
    const vSettings = makeMockVersion('v3', '1.3.0', 'vp', { stage2SettingsModel: 'gemini-1.5-pro' });
    expect(compareStageChanges(vSettings, parent, 'STAGE_2')).toContain('settings');

    // Codebook change in Stage 4
    const altCb: Codebook = {
      ...makeMockCodebook(),
      fields: [],
    };
    const vCb = makeMockVersion('v4', '1.3.0', 'vp', { codebook: altCb });
    expect(compareStageChanges(vCb, parent, 'STAGE_4')).toContain('codebook');
  });

  it('resolveStageSource returns inheritance metadata or falls back to own version', () => {
    const versionWithInheritance = {
      ...makeMockVersion('v120', '1.2.0'),
      stageInheritance: {
        STAGE_1: { status: 'inherited' as const, sourceVersionId: 'v110', sourceSemver: '1.1.0', parentFingerprint: null, reason: 'inherited' },
        STAGE_2: { status: 'own' as const, sourceVersionId: 'v120', sourceSemver: '1.2.0', parentFingerprint: null, reason: 'own' },
        STAGE_3: { status: 'inherited' as const, sourceVersionId: 'v110', sourceSemver: '1.1.0', parentFingerprint: null, reason: 'inherited' },
        STAGE_4: { status: 'inherited' as const, sourceVersionId: 'v110', sourceSemver: '1.1.0', parentFingerprint: null, reason: 'inherited' },
      },
    };

    const s1Res = resolveStageSource(versionWithInheritance, 'STAGE_1');
    expect(s1Res.sourceVersionId).toBe('v110');
    expect(s1Res.sourceSemver).toBe('1.1.0');
    expect(s1Res.isInherited).toBe(true);

    const s2Res = resolveStageSource(versionWithInheritance, 'STAGE_2');
    expect(s2Res.sourceVersionId).toBe('v120');
    expect(s2Res.sourceSemver).toBe('1.2.0');
    expect(s2Res.isInherited).toBe(false);

    const versionWithoutInheritance = makeMockVersion('v100', '1.0.0');
    const fallbackRes = resolveStageSource(versionWithoutInheritance, 'STAGE_1');
    expect(fallbackRes.sourceVersionId).toBe('v100');
    expect(fallbackRes.sourceSemver).toBe('1.0.0');
    expect(fallbackRes.isInherited).toBe(false);
  });

  it('ignores stored stageFingerprints mismatch when content/settings match, marks own on Stage 1 change', () => {
    const pFp = { STAGE_1: 'a', STAGE_2: 'b', STAGE_3: 'c', STAGE_4: 'd' };
    const parent = { ...makeMockVersion('v110', '1.1.0'), hashScheme: 1 as const, stageFingerprints: pFp };
    const storedMismatch = {
      ...makeMockVersion('v120', '1.2.0', 'v110'),
      hashScheme: 1 as const,
      stageFingerprints: { ...pFp, STAGE_1: 'different-stored-fp' },
    };
    expect(computeProtocolStageLineage(storedMismatch, parent).STAGE_1.status).toBe('inherited');
    expect(computeProtocolStageLineage({ ...storedMismatch, hashScheme: 2 as const }, parent).STAGE_1.status).toBe('inherited');
    const changedPrompt = {
      ...storedMismatch,
      prompts: { ...storedMismatch.prompts, stage1: { ...storedMismatch.prompts.stage1, systemPrompt: 'Changed S1' } },
    };
    expect(computeProtocolStageLineage(changedPrompt, parent).STAGE_1.status).toBe('own');
    const baseS1 = storedMismatch.stageSettingsSnapshot!.stage1;
    const changedSettings = { ...storedMismatch, stageSettingsSnapshot: { stage1: { ...baseS1, thinkingLevel: 'HIGH' as const }, stages24: storedMismatch.stageSettingsSnapshot!.stages24 } };
    expect(computeProtocolStageLineage(changedSettings, parent).STAGE_1.status).toBe('own');
  });
});
