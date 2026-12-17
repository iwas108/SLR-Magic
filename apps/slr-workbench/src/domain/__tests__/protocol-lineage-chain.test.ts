import { describe, expect, it } from 'vitest';
import { resolveStageSourceChain } from '../protocol/protocol-lineage-chain';
import type { ProtocolVersion } from '../protocol/protocol-version';

function makeVersion(
  id: string,
  semver: string,
  parentVersionId: string | null = null,
  overrides?: Partial<ProtocolVersion>
): ProtocolVersion {
  return {
    id,
    projectId: 'p1',
    versionNumber: 1,
    semver,
    status: 'FROZEN',
    parentVersionId,
    changeNote: 'Initial',
    prompts: {
      stage1: { systemPrompt: 's1', userPrompt: 'u1' },
      stage2: { systemPrompt: 's2', userPrompt: 'u2' },
      stage3: { systemPrompt: 's3', userPrompt: 'u3' },
      stage4: { systemPrompt: 's4', userPrompt: 'u4' },
    },
    schemas: {
      stage1: { type: 'object' },
      stage2: { type: 'object' },
      stage3: { type: 'object' },
      stage4: { type: 'object', properties: { evidence: {}, fields: { type: 'object', properties: {}, required: [] } }, required: ['evidence', 'fields'] },
    },
    stageSettingsSnapshot: {
      stage1: {
        stageGroup: 'STAGE_1',
        modelId: 'gemini-3.8-flash',
        serviceTier: 'flex',
        thinkingLevel: 'HIGH',
        maxOutputTokens: 16384,
        settingsVersionId: 'sv1',
        version: 1,
      },
      stages24: {
        stageGroup: 'STAGES_2_4',
        modelId: 'gemini-3.8-flash',
        serviceTier: 'flex',
        thinkingLevel: 'HIGH',
        maxOutputTokens: 16384,
        settingsVersionId: 'sv2',
        version: 1,
      },
    },
    codebook: {
      codebook_id: 'cb1',
      version: '1.0.0',
      unit_of_analysis: 'study',
      global_rules: [],
      fields: [],
      content_sha256: 'cb_sha',
    },
    criteria: [],
    qaThresholds: { highMin: 8, moderateMin: 5 },
    contentSha256: 'sha',
    frozenAt: '2026-10-31T00:00:00Z',
    createdAt: '2026-10-31T00:00:00Z',
    ...overrides,
  };
}

describe('resolveStageSourceChain', () => {
  it('handles empty id, missing version, and cycles', () => {
    const map = new Map<string, ProtocolVersion>();
    expect(resolveStageSourceChain((id) => map.get(id), '', 'STAGE_1')).toEqual({
      sourceVersionId: '',
      sourceSemver: '',
      isInherited: false,
    });
    expect(resolveStageSourceChain((id) => map.get(id), 'missing', 'STAGE_1')).toEqual({
      sourceVersionId: 'missing',
      sourceSemver: '',
      isInherited: false,
    });

    const v1 = makeVersion('v1', '1.2.0', 'v2');
    const v2 = makeVersion('v2', '1.3.0', 'v1');
    map.set('v1', v1);
    map.set('v2', v2);
    expect(resolveStageSourceChain((id) => map.get(id), 'v1', 'STAGE_1')).toEqual({
      sourceVersionId: 'v1',
      sourceSemver: '',
      isInherited: true,
    });
  });

  it('resolves legacy 1.1.0, parentFingerprint===null, missing parent, fallback, own, and inherited chains', () => {
    const v110 = makeVersion('v110', '1.1.0', null);
    const v120 = makeVersion('v120', '1.2.0', 'v110', {
      prompts: {
        ...v110.prompts,
        stage2: { systemPrompt: 's2-changed', userPrompt: 'u2' },
      },
    });
    const v130 = makeVersion('v130', '1.3.0', 'v120', {
      prompts: {
        ...v120.prompts,
        stage3: { systemPrompt: 's3-changed', userPrompt: 'u3' },
      },
    });
    const vRootLike = makeVersion('vRootLike', '1.2.0', 'v110', {
      stageInheritance: {
        STAGE_1: { status: 'own', sourceVersionId: 'vRootLike', sourceSemver: '1.2.0', parentFingerprint: null, reason: 'own' },
        STAGE_2: { status: 'own', sourceVersionId: 'vRootLike', sourceSemver: '1.2.0', parentFingerprint: null, reason: 'own' },
        STAGE_3: { status: 'own', sourceVersionId: 'vRootLike', sourceSemver: '1.2.0', parentFingerprint: null, reason: 'own' },
        STAGE_4: { status: 'own', sourceVersionId: 'vRootLike', sourceSemver: '1.2.0', parentFingerprint: null, reason: 'own' },
      },
    });
    const vOrphanWithInh = makeVersion('vOrphanWithInh', '1.2.0', 'missing-parent', {
      stageInheritance: {
        STAGE_1: { status: 'inherited', sourceVersionId: 'v110', sourceSemver: '1.1.0', parentFingerprint: 'fp', reason: 'inherited' },
        STAGE_2: { status: 'own', sourceVersionId: 'vOrphanWithInh', sourceSemver: '1.2.0', parentFingerprint: 'fp', reason: 'own' },
        STAGE_3: { status: 'own', sourceVersionId: 'vOrphanWithInh', sourceSemver: '1.2.0', parentFingerprint: 'fp', reason: 'own' },
        STAGE_4: { status: 'own', sourceVersionId: 'vOrphanWithInh', sourceSemver: '1.2.0', parentFingerprint: 'fp', reason: 'own' },
      },
    });
    const vOrphanNoInh = makeVersion('vOrphanNoInh', '1.2.0', 'missing-parent');

    const map = new Map<string, ProtocolVersion>(
      [v110, v120, v130, vRootLike, vOrphanWithInh, vOrphanNoInh].map((v) => [v.id, v])
    );
    const find = (id: string) => map.get(id);

    expect(resolveStageSourceChain(find, 'v130', 'STAGE_1')).toEqual({
      sourceVersionId: 'v110',
      sourceSemver: '1.1.0',
      isInherited: true,
    });
    expect(resolveStageSourceChain(find, 'v130', 'STAGE_3')).toEqual({
      sourceVersionId: 'v130',
      sourceSemver: '1.3.0',
      isInherited: false,
    });
    expect(resolveStageSourceChain(find, 'vRootLike', 'STAGE_1')).toEqual({
      sourceVersionId: 'vRootLike',
      sourceSemver: '1.2.0',
      isInherited: false,
    });
    expect(resolveStageSourceChain(find, 'vOrphanWithInh', 'STAGE_1')).toEqual({
      sourceVersionId: 'v110',
      sourceSemver: '1.1.0',
      isInherited: true,
    });
    expect(resolveStageSourceChain(find, 'vOrphanNoInh', 'STAGE_1')).toEqual({
      sourceVersionId: 'vOrphanNoInh',
      sourceSemver: '1.2.0',
      isInherited: false,
    });
  });
});
