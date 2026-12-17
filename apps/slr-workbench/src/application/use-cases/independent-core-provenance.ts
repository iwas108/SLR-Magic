import type { AuditEventRecord } from '@/application/ports';
import type { AuditEventRepositoryPort, ValidationRepositoryPort } from '@/application/ports';
import {
  buildIndependentCoreRoster,
  type IndependentCoreRosterEntry,
  type ReplacementPopulationSource,
  type SampleMemberReplacementEvent,
  type SampleMemberWithdrawalEvent,
} from '@/domain/validation/independent-core-replacement';
import type { SampleMemberRecord, SampleRecord } from '@/domain/validation/types';

export interface FrozenCodingPairSnapshot {
  readonly recordId: string;
  readonly sampleOrder: number;
  readonly humanCodingId: string | null;
  readonly aiCodingId: string | null;
}

export interface IndependentCoreProvenance {
  readonly pilotExcludedRecordIds: readonly string[];
  readonly manualExcludedRecordIds: readonly string[];
  readonly excludedQueries: readonly string[];
  readonly storedDrawPopulationIds: readonly string[] | null;
  readonly poolFrozenAt: string | null;
  readonly populationSha256: string | null;
  readonly priorReplacementPopulation: {
    readonly ids: readonly string[];
    readonly source: ReplacementPopulationSource;
  } | null;
  readonly frozenMemberCodingPairs: readonly FrozenCodingPairSnapshot[] | null;
  readonly withdrawals: readonly SampleMemberWithdrawalEvent[];
  readonly replacements: readonly SampleMemberReplacementEvent[];
  readonly withdrawnByRecordId: ReadonlyMap<string, SampleMemberWithdrawalEvent>;
  readonly replacementByRecordId: ReadonlyMap<string, SampleMemberReplacementEvent>;
  readonly activeMembers: readonly SampleMemberRecord[];
  readonly roster: readonly IndependentCoreRosterEntry[];
}

function parseEventJson(ev: AuditEventRecord): Record<string, unknown> | null {
  try {
    return JSON.parse(ev.payloadJson) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function parsePopulationSource(raw: unknown): ReplacementPopulationSource | null {
  if (raw === 'STORED' || raw === 'RECONSTRUCTED_VERIFIED' || raw === 'FALLBACK') {
    return raw;
  }
  return null;
}

export function loadIndependentCoreProvenance(
  deps: { readonly auditEvents?: AuditEventRepositoryPort; readonly validation: ValidationRepositoryPort },
  projectId: string,
  sample: SampleRecord,
  titleByRecordId: ReadonlyMap<string, string>,
  fallbackPilotIds: readonly string[] = []
): IndependentCoreProvenance {
  const members = deps.validation.listSampleMembers(projectId, sample.id);
  const sampleEvents = (deps.auditEvents?.listByProject(projectId) ?? [])
    .filter((e) => e.entityId === sample.id);

  let pilotExcludedRecordIds = [...fallbackPilotIds];
  let manualExcludedRecordIds: string[] = [];
  let excludedQueries: string[] = [];
  let storedDrawPopulationIds: string[] | null = null;
  let poolFrozenAt: string | null = null;
  let populationSha256: string | null = null;
  let priorReplacementPopulation: { ids: string[]; source: ReplacementPopulationSource } | null = null;
  let frozenMemberCodingPairs: FrozenCodingPairSnapshot[] | null = null;
  const withdrawals: SampleMemberWithdrawalEvent[] = [];
  const replacements: SampleMemberReplacementEvent[] = [];

  for (const ev of sampleEvents) {
    const parsed = parseEventJson(ev);
    if (!parsed) continue;
    if (ev.eventType === 'SAMPLE_DRAWN') {
      if (Array.isArray(parsed.pilotExcludedRecordIds)) pilotExcludedRecordIds = parsed.pilotExcludedRecordIds.map(String);
      if (Array.isArray(parsed.manualExcludedRecordIds)) manualExcludedRecordIds = parsed.manualExcludedRecordIds.map(String);
      if (Array.isArray(parsed.excludedQueries)) excludedQueries = parsed.excludedQueries.map(String);
      if (Array.isArray(parsed.populationRecordIds)) storedDrawPopulationIds = parsed.populationRecordIds.map(String);
      if (typeof parsed.poolFrozenAt === 'string') poolFrozenAt = parsed.poolFrozenAt;
      if (typeof parsed.populationSha256 === 'string') populationSha256 = parsed.populationSha256;
    } else if (ev.eventType === 'SAMPLE_SUPERSEDED' && Array.isArray(parsed.frozenMemberCodingPairs)) {
      frozenMemberCodingPairs = parsed.frozenMemberCodingPairs
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object' && typeof (item as Record<string, unknown>).recordId === 'string'))
        .map((item) => ({
          recordId: String(item.recordId),
          sampleOrder: typeof item.sampleOrder === 'number' ? item.sampleOrder : -1,
          humanCodingId: typeof item.humanCodingId === 'string' ? item.humanCodingId : null,
          aiCodingId: typeof item.aiCodingId === 'string' ? item.aiCodingId : null,
        }));
    } else if (ev.eventType === 'SAMPLE_MEMBER_WITHDRAWN' && typeof parsed.recordId === 'string') {
      const ord = typeof parsed.sampleOrder === 'number' ? parsed.sampleOrder : -1;
      withdrawals.push({
        recordId: parsed.recordId,
        sampleOrder: ord,
        status: 'WITHDRAWN_INELIGIBLE',
        reason: typeof parsed.reason === 'string' ? parsed.reason : 'No longer a current Stage 2 include',
        withdrawnAt: typeof parsed.withdrawnAt === 'string' ? parsed.withdrawnAt : ev.createdAt,
      });
    } else if (ev.eventType === 'SAMPLE_MEMBER_REPLACED' && typeof parsed.recordId === 'string') {
      const popSource = parsePopulationSource(parsed.population_source ?? parsed.populationSource);
      if (!priorReplacementPopulation && Array.isArray(parsed.basePopulationRecordIds)) {
        priorReplacementPopulation = {
          ids: parsed.basePopulationRecordIds.map(String),
          source: popSource ?? 'FALLBACK',
        };
      }
      replacements.push({
        recordId: parsed.recordId,
        sampleOrder: typeof parsed.sampleOrder === 'number' ? parsed.sampleOrder : -1,
        replacesSampleOrder: typeof parsed.replacesSampleOrder === 'number' ? parsed.replacesSampleOrder : null,
        replacesRecordId: typeof parsed.replacesRecordId === 'string' ? parsed.replacesRecordId : null,
        populationSource: popSource,
        reason: typeof parsed.reason === 'string' ? parsed.reason : 'Replacement for ineligible draw',
        permutationIndex: typeof parsed.permutationIndex === 'number' ? parsed.permutationIndex : -1,
        drawnAt: typeof parsed.drawnAt === 'string' ? parsed.drawnAt : ev.createdAt,
      });
    }
  }

  const withdrawnByRecordId = new Map(withdrawals.map((w) => [w.recordId, w]));
  const replacementByRecordId = new Map(replacements.map((r) => [r.recordId, r]));
  const activeMembers = members.filter((m) => !withdrawnByRecordId.has(m.recordId));
  const roster = buildIndependentCoreRoster({ members, withdrawals, replacements, titleByRecordId });

  return {
    pilotExcludedRecordIds,
    manualExcludedRecordIds,
    excludedQueries,
    storedDrawPopulationIds,
    poolFrozenAt,
    populationSha256,
    priorReplacementPopulation,
    frozenMemberCodingPairs,
    withdrawals,
    replacements,
    withdrawnByRecordId,
    replacementByRecordId,
    activeMembers,
    roster,
  };
}

export function loadActiveIndependentCoreRecordIds(
  deps: { readonly auditEvents?: AuditEventRepositoryPort; readonly validation: ValidationRepositoryPort },
  projectId: string
): string[] {
  const sample = deps.validation
    .listSamples(projectId)
    .find((s) => s.sampleType === 'STAGE4_INDEPENDENT_CORE' && !s.supersededAt);
  if (!sample) return [];
  const prov = loadIndependentCoreProvenance(deps, projectId, sample, new Map());
  return prov.activeMembers.map((m) => m.recordId);
}
