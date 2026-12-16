import { sha256Hex } from '../shared/sha256';
import type { Codebook } from './codebook-types';
import type {
  ProtocolStageGroupSnapshot,
  ProtocolStageSettingsSnapshot,
  ProtocolVersion,
  StagePromptPair,
} from './protocol-version';

export type ScreeningStage = 'STAGE_1' | 'STAGE_2' | 'STAGE_3' | 'STAGE_4';

export const SCREENING_STAGES: ReadonlyArray<ScreeningStage> = [
  'STAGE_1',
  'STAGE_2',
  'STAGE_3',
  'STAGE_4',
];

export type StageFingerprints = Record<ScreeningStage, string>;

export interface StageInheritance {
  readonly status: 'own' | 'inherited';
  readonly sourceVersionId: string;
  readonly sourceSemver: string;
  readonly parentFingerprint: string | null;
  readonly reason: string;
}

export type ProtocolStageLineage = Record<ScreeningStage, StageInheritance>;

export interface StageFingerprintInput {
  readonly stage: ScreeningStage;
  readonly prompt: StagePromptPair;
  readonly schema: Record<string, unknown>;
  readonly settings: ProtocolStageGroupSnapshot | null;
  readonly codebook?: Codebook | string | unknown;
}

export function normalizeCodebookForHash(
  rawCodebook: Codebook | string | unknown
): Omit<Codebook, 'content_sha256' | 'version' | 'status' | 'created_at'> {
  if (!rawCodebook) {
    return {} as Omit<Codebook, 'content_sha256' | 'version' | 'status' | 'created_at'>;
  }
  const codebook =
    typeof rawCodebook === 'string'
      ? (JSON.parse(rawCodebook) as Record<string, unknown>)
      : (rawCodebook as Record<string, unknown>);

  const {
    content_sha256: _ignoredSha,
    version: _ignoredVersion,
    status: _ignoredStatus,
    created_at: _ignoredCreatedAt,
    ...content
  } = codebook;

  return content as Omit<Codebook, 'content_sha256' | 'version' | 'status' | 'created_at'>;
}

/**
 * Fingerprint-only JSON canonicaliser:
 * - Recursively sorts object keys lexicographically.
 * - Normalizes CRLF line endings (\r\n -> \n) in strings.
 * - Omits undefined properties to guarantee canonical output across platforms and serializations.
 */
export function canonicalJsonStringifyForFingerprint(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'string') {
      return JSON.stringify(value.replace(/\r\n/g, '\n'));
    }
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJsonStringifyForFingerprint(item)).join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  const sortedKeys = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort();
  const pairs = sortedKeys.map(
    (key) => `${JSON.stringify(key)}:${canonicalJsonStringifyForFingerprint(record[key])}`
  );
  return `{${pairs.join(',')}}`;
}

export function computeStageContentFingerprint(
  input: Omit<StageFingerprintInput, 'settings'>
): string {
  const payload: Record<string, unknown> = {
    stage: input.stage,
    systemPrompt: input.prompt.systemPrompt.replace(/\r\n/g, '\n'),
    userPrompt: input.prompt.userPrompt.replace(/\r\n/g, '\n'),
    schema: input.schema,
  };
  if (input.stage === 'STAGE_4' && input.codebook) {
    payload.codebook = normalizeCodebookForHash(input.codebook);
  }
  return sha256Hex(canonicalJsonStringifyForFingerprint(payload));
}

export function areStageSettingsEqualByValue(
  a: ProtocolStageGroupSnapshot | null,
  b: ProtocolStageGroupSnapshot | null
): boolean {
  if (!a || !b) return a === b;
  return (
    a.modelId === b.modelId &&
    a.serviceTier === b.serviceTier &&
    a.thinkingLevel === b.thinkingLevel &&
    a.maxOutputTokens === b.maxOutputTokens &&
    Boolean(a.stream) === Boolean(b.stream)
  );
}

export function computeStageFingerprint(input: StageFingerprintInput): string {
  const settingsPayload = input.settings
    ? {
        modelId: input.settings.modelId,
        serviceTier: input.settings.serviceTier,
        thinkingLevel: input.settings.thinkingLevel,
        maxOutputTokens: input.settings.maxOutputTokens,
        stream: Boolean(input.settings.stream),
        temperature: 1.0,
      }
    : null;

  const payload: Record<string, unknown> = {
    stage: input.stage,
    systemPrompt: input.prompt.systemPrompt.replace(/\r\n/g, '\n'),
    userPrompt: input.prompt.userPrompt.replace(/\r\n/g, '\n'),
    schema: input.schema,
    settings: settingsPayload,
  };

  if (input.stage === 'STAGE_4' && input.codebook) {
    payload.codebook = normalizeCodebookForHash(input.codebook);
  }

  return sha256Hex(canonicalJsonStringifyForFingerprint(payload));
}

export function getSettingsForStage(
  snapshot: ProtocolStageSettingsSnapshot | null,
  stage: ScreeningStage
): ProtocolStageGroupSnapshot | null {
  if (!snapshot) return null;
  if (stage === 'STAGE_1') return snapshot.stage1;
  if (stage === 'STAGE_4') return snapshot.stage4 ?? snapshot.stages24;
  return snapshot.stages24;
}

export function computeProtocolStageFingerprints(
  version: Pick<
    ProtocolVersion,
    'prompts' | 'schemas' | 'stageSettingsSnapshot' | 'codebook'
  >
): StageFingerprints {
  return {
    STAGE_1: computeStageFingerprint({
      stage: 'STAGE_1',
      prompt: version.prompts.stage1,
      schema: version.schemas.stage1,
      settings: getSettingsForStage(version.stageSettingsSnapshot, 'STAGE_1'),
    }),
    STAGE_2: computeStageFingerprint({
      stage: 'STAGE_2',
      prompt: version.prompts.stage2,
      schema: version.schemas.stage2,
      settings: getSettingsForStage(version.stageSettingsSnapshot, 'STAGE_2'),
    }),
    STAGE_3: computeStageFingerprint({
      stage: 'STAGE_3',
      prompt: version.prompts.stage3,
      schema: version.schemas.stage3,
      settings: getSettingsForStage(version.stageSettingsSnapshot, 'STAGE_3'),
    }),
    STAGE_4: computeStageFingerprint({
      stage: 'STAGE_4',
      prompt: version.prompts.stage4,
      schema: version.schemas.stage4,
      settings: getSettingsForStage(version.stageSettingsSnapshot, 'STAGE_4'),
      codebook: version.codebook,
    }),
  };
}

function stageKey(stage: ScreeningStage): 'stage1' | 'stage2' | 'stage3' | 'stage4' {
  return stage === 'STAGE_1' ? 'stage1' : stage === 'STAGE_2' ? 'stage2' : stage === 'STAGE_3' ? 'stage3' : 'stage4';
}

function getStageContentFp(v: ProtocolVersion, stage: ScreeningStage): string {
  const key = stageKey(stage);
  return computeStageContentFingerprint({
    stage, prompt: v.prompts[key], schema: v.schemas[key], codebook: v.codebook,
  });
}

function buildStageLineageEntry(version: ProtocolVersion, parent: ProtocolVersion, st: ScreeningStage): StageInheritance {
  const verContentFp = getStageContentFp(version, st);
  const parContentFp = getStageContentFp(parent, st);
  const verSettings = getSettingsForStage(version.stageSettingsSnapshot, st);
  const parSettings = getSettingsForStage(parent.stageSettingsSnapshot, st);
  if (verContentFp === parContentFp && areStageSettingsEqualByValue(verSettings, parSettings)) {
    const parInh = parent.stageInheritance?.[st];
    const sourceVersionId = parInh?.status === 'inherited' ? parInh.sourceVersionId : parent.id;
    const sourceSemver = parInh?.status === 'inherited' ? parInh.sourceSemver : parent.semver;
    return { status: 'inherited', sourceVersionId, sourceSemver, parentFingerprint: parContentFp, reason: `inherited from v${sourceSemver} (identical prompt, schema and settings)` };
  }
  const changes = compareStageChanges(version, parent, st);
  return { status: 'own', sourceVersionId: version.id, sourceSemver: version.semver, parentFingerprint: parContentFp, reason: `own (changed: ${changes.join(', ')})` };
}

export function compareStageChanges(
  version: ProtocolVersion,
  parent: ProtocolVersion,
  stage: ScreeningStage
): string[] {
  const changes: string[] = [];
  const key = stageKey(stage);

  if (version.prompts[key].systemPrompt.replace(/\r\n/g, '\n') !== parent.prompts[key].systemPrompt.replace(/\r\n/g, '\n')) {
    changes.push('system prompt');
  }
  if (version.prompts[key].userPrompt.replace(/\r\n/g, '\n') !== parent.prompts[key].userPrompt.replace(/\r\n/g, '\n')) {
    changes.push('user prompt');
  }
  if (
    canonicalJsonStringifyForFingerprint(version.schemas[key]) !==
    canonicalJsonStringifyForFingerprint(parent.schemas[key])
  ) {
    changes.push('schema');
  }
  const verSettings = getSettingsForStage(version.stageSettingsSnapshot, stage);
  const parSettings = getSettingsForStage(parent.stageSettingsSnapshot, stage);
  if (!areStageSettingsEqualByValue(verSettings, parSettings)) {
    changes.push('settings');
  }
  if (
    stage === 'STAGE_4' &&
    canonicalJsonStringifyForFingerprint(normalizeCodebookForHash(version.codebook)) !==
      canonicalJsonStringifyForFingerprint(normalizeCodebookForHash(parent.codebook))
  ) {
    changes.push('codebook');
  }
  return changes;
}

export function computeProtocolStageLineage(
  version: ProtocolVersion,
  parent: ProtocolVersion | null
): ProtocolStageLineage {
  const isLegacyVersion = version.semver === '1.0.0' || version.semver === '1.1.0';
  if (!parent || isLegacyVersion) {
    const makeOwn = (): StageInheritance => ({
      status: 'own',
      sourceVersionId: version.id,
      sourceSemver: version.semver,
      parentFingerprint: null,
      reason: 'own (initial or legacy frozen version)',
    });
    return { STAGE_1: makeOwn(), STAGE_2: makeOwn(), STAGE_3: makeOwn(), STAGE_4: makeOwn() };
  }

  const result: Partial<ProtocolStageLineage> = {};
  for (const st of SCREENING_STAGES) {
    result[st] = buildStageLineageEntry(version, parent, st);
  }
  return result as ProtocolStageLineage;
}

export function resolveStageSource(
  version: ProtocolVersion,
  stage: ScreeningStage
): { sourceVersionId: string; sourceSemver: string; isInherited: boolean } {
  const inheritance = version.stageInheritance?.[stage];
  if (inheritance) {
    return {
      sourceVersionId: inheritance.sourceVersionId,
      sourceSemver: inheritance.sourceSemver,
      isInherited: inheritance.status === 'inherited',
    };
  }
  return {
    sourceVersionId: version.id,
    sourceSemver: version.semver,
    isInherited: false,
  };
}
