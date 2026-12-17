import type {
  AppSettingsRepositoryPort,
  AuditEventRepositoryPort,
  FulltextRepositoryPort,
  IdentificationRepositoryPort,
  ProtocolRepositoryPort,
  ScreeningRepositoryPort,
  ValidationRepositoryPort,
} from '@/application/ports';
import type { CodingRepositoryPort } from '@/application/ports/coding-ports';
import { isBlindCoreCodingRole, type CodingRecordEntity } from '@/domain/coding/types';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import type { RunCallDetailRecord } from '@/domain/screening/run-call-detail';
import type { RunFeedItem } from '@/domain/screening/run-telemetry';
import type { LlmCallRecord } from '@/domain/screening/types';
import {
  getD38ExposureCutoffMs,
  resolveD38OtherMethodsPoolAndReadiness,
} from './independent-core-pool-use-case';
import { loadIndependentCoreProvenance } from './independent-core-provenance';

export { getD38ExposureCutoffMs };

export type Stage4BlindLockReason = 'SNOWBALL_PRE_DRAW_LOCK' | 'INDEPENDENT_CORE_PENDING';

export interface Stage4BlindLockState {
  readonly lockedRecordIds: ReadonlySet<string>;
  readonly reasonByRecordId: ReadonlyMap<string, Stage4BlindLockReason>;
  readonly preDrawLockActive: boolean;
  readonly activeSampleLocked: boolean;
}

export interface BlindLockDeps {
  readonly validation?: ValidationRepositoryPort;
  readonly coding?: CodingRepositoryPort;
  readonly protocols?: ProtocolRepositoryPort;
  readonly identification?: IdentificationRepositoryPort;
  readonly screening?: ScreeningRepositoryPort;
  readonly fulltexts?: FulltextRepositoryPort;
  readonly auditEvents?: AuditEventRepositoryPort;
  readonly appSettings?: AppSettingsRepositoryPort;
}

export function snowballPreDrawBlindLockKey(projectId: string): string {
  return `validation.snowballPreDrawBlindLock.${projectId}`;
}

function emptyBlindLockState(): Stage4BlindLockState {
  return {
    lockedRecordIds: new Set(),
    reasonByRecordId: new Map(),
    preDrawLockActive: false,
    activeSampleLocked: false,
  };
}

function countValidBlindHumanCodingsForMembers(
  allCoding: readonly CodingRecordEntity[],
  activeMemberIds: ReadonlySet<string>,
  activeProtoId: string | null
): number {
  const codedIds = new Set<string>();
  for (const rec of allCoding) {
    if (!activeMemberIds.has(rec.recordId) || rec.supersededBy !== null) continue;
    if (rec.coderType !== 'HUMAN' || !isBlindCoreCodingRole(rec.codingRole) || rec.status === 'INVALID') continue;
    if (activeProtoId && rec.protocolVersionId && rec.protocolVersionId !== activeProtoId) continue;
    codedIds.add(rec.recordId);
  }
  return codedIds.size;
}

export function resolveStage4BlindLockState(
  deps: BlindLockDeps,
  projectId: string,
  options?: { readonly exposureCutoffMs?: number }
): Stage4BlindLockState {
  if (!deps.validation || !deps.coding || !deps.auditEvents) {
    return emptyBlindLockState();
  }
  const coreSamples = deps.validation
    .listSamples(projectId)
    .filter((s) => s.sampleType === 'STAGE4_INDEPENDENT_CORE');
  const activeSample = coreSamples.find((s) => !s.supersededAt) ?? null;
  const allCoding = deps.coding.listAll(projectId);

  if (activeSample) {
    const prov = loadIndependentCoreProvenance(
      { validation: deps.validation, auditEvents: deps.auditEvents },
      projectId,
      activeSample,
      new Map()
    );
    const activeMemberIds = new Set(prov.activeMembers.map((m) => m.recordId));
    const activeProtoId = deps.protocols
      ? (selectActiveProtocolVersion(deps.protocols.listByProject(projectId))?.id ?? null)
      : null;
    const codedCount = countValidBlindHumanCodingsForMembers(allCoding, activeMemberIds, activeProtoId);
    const isComplete =
      prov.activeMembers.length > 0 &&
      prov.activeMembers.length >= activeSample.targetSize &&
      codedCount === prov.activeMembers.length;
    if (isComplete) {
      return emptyBlindLockState();
    }
    const reasonByRecordId = new Map<string, Stage4BlindLockReason>();
    for (const id of activeMemberIds) {
      reasonByRecordId.set(id, 'INDEPENDENT_CORE_PENDING');
    }
    return {
      lockedRecordIds: activeMemberIds,
      reasonByRecordId,
      preDrawLockActive: false,
      activeSampleLocked: true,
    };
  }

  const preDrawEnabled = deps.appSettings?.get<boolean>(snowballPreDrawBlindLockKey(projectId)) === true;
  if (!preDrawEnabled || !deps.identification || !deps.screening || !deps.fulltexts || !deps.protocols) {
    return emptyBlindLockState();
  }

  const d38 = resolveD38OtherMethodsPoolAndReadiness(
    {
      identification: deps.identification,
      screening: deps.screening,
      fulltexts: deps.fulltexts,
      protocols: deps.protocols,
      validation: deps.validation,
      coding: deps.coding,
    },
    projectId,
    options
  );
  const lockedIds = new Set(d38.eligibleRecordIds);
  const reasonByRecordId = new Map<string, Stage4BlindLockReason>();
  for (const id of lockedIds) {
    reasonByRecordId.set(id, 'SNOWBALL_PRE_DRAW_LOCK');
  }
  return {
    lockedRecordIds: lockedIds,
    reasonByRecordId,
    preDrawLockActive: true,
    activeSampleLocked: false,
  };
}

export function redactStage4LlmCallsForBlindLock(
  calls: readonly LlmCallRecord[],
  lockedRecordIds: ReadonlySet<string>
): LlmCallRecord[] {
  if (lockedRecordIds.size === 0) return [...calls];
  return calls.map((c) =>
    lockedRecordIds.has(c.recordId)
      ? { ...c, rawResponseText: '[Hidden — blind core-check lock active]' }
      : c
  );
}

const TECHNICAL_NEEDS_HUMAN_REASONS = new Set<string>([
  'OUTPUT_TOKEN_CUTOFF',
  'PDF_LIMIT_EXCEEDED',
  'PDF_MISSING_ON_DISK',
  'PDF_EXTRACTION_FAILED',
  'LLM_TIMEOUT',
  'LLM_HTTP_ERROR',
  'PARSE_FAILED',
  'SCHEMA_VALIDATION_FAILED',
]);

export function redactStage4RunFeedItemsForBlindLock(
  items: readonly RunFeedItem[],
  lockedRecordIds: ReadonlySet<string>
): RunFeedItem[] {
  if (lockedRecordIds.size === 0) return [...items];
  return items.map((item) => {
    if (!lockedRecordIds.has(item.recordId)) return item;
    const filteredReasons = item.needsHumanReasons.filter(
      (r) => TECHNICAL_NEEDS_HUMAN_REASONS.has(r) || r === item.errorCode
    );
    return {
      ...item,
      decision: null,
      primaryCode: null,
      allCodes: [],
      needsHuman: filteredReasons.length > 0,
      needsHumanReasons: filteredReasons,
      firstQuote: null,
      unverifiedQuote: null,
      verifiedQuotesCount: 0,
      totalQuotesCount: 0,
      blindLocked: true,
    };
  });
}

export function redactStage4CallDetailForBlindLock(
  detail: RunCallDetailRecord,
  lockedRecordIds: ReadonlySet<string>
): RunCallDetailRecord {
  if (detail.stage !== 'STAGE_4' || !lockedRecordIds.has(detail.recordId)) {
    return detail;
  }
  const filteredReasons = detail.needsHumanReasons.filter(
    (r) => TECHNICAL_NEEDS_HUMAN_REASONS.has(r) || r === detail.errorCode
  );
  return {
    ...detail,
    rawResponseText: '',
    parsedPayload: null,
    decision: null,
    primaryCode: null,
    allCodes: [],
    qaTotal: null,
    qaBand: null,
    needsHuman: filteredReasons.length > 0,
    needsHumanReasons: filteredReasons,
    codingValidationFlags: [],
    quotes: [],
    quoteLengthWarnings: undefined,
    verifiedQuotesCount: 0,
    totalQuotesCount: 0,
    blindLocked: true,
  };
}
