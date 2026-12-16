import type { CodebookDef } from '@/domain/coding/validate';
import type { CanonicalRecord } from '@/domain/identification/types';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import { err, ok, type Result } from '@/domain/shared/result';
import { sha256Hex } from '@/domain/shared/sha256';
import { generateUlid } from '@/domain/shared/ulid';
import { computeIndependentCoreAgreement, matchExclusionQueries, type ExclusionCandidateRecord, type IndependentCoreCheckState, type IndependentCoreExcludedRecord } from '@/domain/validation/independent-core-check';
import { D38_EXCLUDED_RECORD_ID_SUFFIXES, matchesExcludedIdSuffix } from '@/domain/validation/independent-core-pool';
import { drawSeededRandomSample } from '@/domain/validation/sampling';
import type { SampleMemberRecord, SamplePoolScope, SampleRecord } from '@/domain/validation/types';
import { resolveStage4BlindLockState, snowballPreDrawBlindLockKey } from './independent-core-blindness';
import { exportIndependentCoreAgreementCsv } from './independent-core-export-use-case';
import { resolveD38OtherMethodsPoolAndReadiness } from './independent-core-pool-use-case';
import { loadIndependentCoreProvenance } from './independent-core-replacement-use-case';
import { collectCorePairs, loadSupersededIndependentCoreSummaries } from './independent-core-supersession';
import { loadStage3_4PilotSample } from './pilot-sample-use-cases';
import { listStage4IncludedCanonicalRecords } from './run-stage-helper';
import type { AppSettingsRepositoryPort } from '../ports';
import type { ValidationUseCaseDeps } from './validation-dto';

export type IndependentCoreCheckDto = IndependentCoreCheckState;
export { exportIndependentCoreAgreementCsv };

function nextId(deps: Pick<ValidationUseCaseDeps, 'clock'>): string {
  return generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10));
}

function toCandidate(r: CanonicalRecord): ExclusionCandidateRecord {
  return { id: r.id, shortId: r.id.slice(-8), title: r.title, authors: r.authors ?? '', year: r.year ?? null, venue: r.venue ?? '', doi: r.doi ?? null };
}

function toExcludedDto(r: CanonicalRecord, reason: 'PILOT_SAMPLE' | 'MANUAL_EXCLUSION'): IndependentCoreExcludedRecord {
  return { recordId: r.id, shortId: r.id.slice(-8), title: r.title, authors: r.authors ?? '', year: r.year ?? null, reason };
}

function listLegacyStage4Pool(deps: ValidationUseCaseDeps, projectId: string) {
  const combined = listStage4IncludedCanonicalRecords(deps, projectId, { requireActiveFile: false });
  const pilot = loadStage3_4PilotSample(deps, projectId);
  const pilotIdSet = new Set(pilot?.recordIds ?? []);
  const pilotExcludedRecords = combined.filter((r) => pilotIdSet.has(r.id));
  const eligibleNonPilot = combined.filter((r) => !pilotIdSet.has(r.id));
  return { allStage4: combined, pilotExcludedRecords, eligibleNonPilot };
}

export function drawIndependentCoreSample(
  deps: ValidationUseCaseDeps & { readonly appSettings?: AppSettingsRepositoryPort },
  input: {
    readonly projectId: string;
    readonly seed?: string;
    readonly targetSize?: number;
    readonly excludedRecordIds?: readonly string[];
    readonly excludedQueries?: readonly string[];
    readonly allowRedraw?: boolean;
    readonly poolScope?: SamplePoolScope;
    readonly confirmIncompletePool?: boolean;
  }
): Result<{
  readonly sample: SampleRecord;
  readonly members: readonly SampleMemberRecord[];
  readonly pilotExcludedRecordIds: readonly string[];
  readonly manualExcludedRecordIds: readonly string[];
}> {
  if (!deps.projects.findById(input.projectId)) {
    return err('NOT_FOUND', `Project '${input.projectId}' was not found.`);
  }
  const coreSamples = deps.validation.listSamples(input.projectId).filter((s) => s.sampleType === 'STAGE4_INDEPENDENT_CORE');
  const existing = coreSamples.find((s) => !s.supersededAt);
  const hasSuperseded = coreSamples.some((s) => Boolean(s.supersededAt));
  const preDrawLockActive = deps.appSettings?.get<boolean>(snowballPreDrawBlindLockKey(input.projectId)) === true;
  const isD38LockedState = !existing && (preDrawLockActive || hasSuperseded);

  if (isD38LockedState && input.poolScope !== 'OTHER_METHODS_ONLY') {
    return err('CONFLICT', 'D38: legacy ALL_STAGE2_INCLUDES draw is blocked after supersession; use poolScope OTHER_METHODS_ONLY.');
  }
  if (existing) {
    if (!input.allowRedraw) {
      return err('CONFLICT', 'Independent core-field sample already exists for this project.');
    }
    const existingMemberSet = new Set(deps.validation.listSampleMembers(input.projectId, existing.id).map((m) => m.recordId));
    const hasBlindHuman = deps.coding.listAll(input.projectId).some(
      (c) => existingMemberSet.has(c.recordId) && c.supersededBy === null && c.coderType === 'HUMAN' && c.codingRole === 'BLIND_CORE_CHECK' && c.status !== 'INVALID'
    );
    if (hasBlindHuman) {
      return err('CONFLICT', 'Cannot redraw after blind human coding has started.');
    }
  }

  const effectivePoolScope: SamplePoolScope = input.poolScope ?? (isD38LockedState ? 'OTHER_METHODS_ONLY' : 'ALL_STAGE2_INCLUDES');
  const d38 = effectivePoolScope === 'OTHER_METHODS_ONLY' ? resolveD38OtherMethodsPoolAndReadiness(deps, input.projectId) : null;
  if (d38 && d38.readiness.hasAwaitingWork && !input.confirmIncompletePool) {
    return err('CONFLICT', 'Other-methods arm still has awaiting screening/retrieval records; confirm freezing the incomplete pool to draw now.');
  }

  const legacyPool = d38 ? null : listLegacyStage4Pool(deps, input.projectId);
  const eligibleRecords = d38 ? d38.eligibleRecords : legacyPool!.eligibleNonPilot;
  const pilotExcludedRecords = d38 ? d38.pilotExcludedRecords : legacyPool!.pilotExcludedRecords;
  const outOfScopeRecords = d38 ? d38.outOfScopeCandidates : legacyPool!.pilotExcludedRecords;
  const seed = input.seed?.trim() || (effectivePoolScope === 'OTHER_METHODS_ONLY' ? 'stage4-independent-core-snowball' : 'stage4-independent-core');
  const targetSize = input.targetSize ?? 5;
  const candidates = eligibleRecords.map(toCandidate);
  const outOfScopeCandidates = outOfScopeRecords.map(toCandidate);
  const manualSet = new Set<string>();

  for (const rawId of input.excludedRecordIds ?? []) {
    const token = rawId.trim().toUpperCase();
    if (!token) continue;
    const hit = eligibleRecords.find((r) => r.id.toUpperCase() === token || r.id.toUpperCase().endsWith(token));
    const inOutOfScope = !hit && (outOfScopeRecords.some((r) => r.id.toUpperCase() === token || r.id.toUpperCase().endsWith(token)) || (effectivePoolScope === 'OTHER_METHODS_ONLY' && matchesExcludedIdSuffix(token, D38_EXCLUDED_RECORD_ID_SUFFIXES)));
    if (!hit && !inOutOfScope) return err('VALIDATION_ERROR', `Excluded record '${rawId}' was not found in Stage 4 included papers.`);
    if (hit) manualSet.add(hit.id);
  }

  const cleanQueries = (input.excludedQueries ?? []).map((q) => q.trim()).filter((q) => q.length > 0);
  if (cleanQueries.length > 0) {
    const matchRes = matchExclusionQueries(candidates, cleanQueries, outOfScopeCandidates);
    const unmatched = matchRes.unmatchedQueries.filter((q) => !(effectivePoolScope === 'OTHER_METHODS_ONLY' && matchesExcludedIdSuffix(q, D38_EXCLUDED_RECORD_ID_SUFFIXES)));
    if (unmatched.length > 0) {
      return err('VALIDATION_ERROR', `Could not match exclusion query: ${unmatched.join('; ')}`);
    }
    if (matchRes.ambiguousQueries.length > 0) {
      const desc = matchRes.ambiguousQueries.map((a) => `${a.query} (${a.matches.length} matches)`).join('; ');
      return err('VALIDATION_ERROR', `Ambiguous exclusion query: ${desc}`);
    }
    for (const m of matchRes.matched) manualSet.add(m.record.id);
  }

  const populationRecordIds = eligibleRecords.filter((r) => !manualSet.has(r.id)).map((r) => r.id);
  const drawn = drawSeededRandomSample({ populationRecordIds, targetSize, seed });
  if (!drawn.ok) return drawn;

  const nowIso = deps.clock.nowIso();
  const sampleId = nextId(deps);
  const sortedPopulationIds = Array.from(new Set(populationRecordIds)).sort();
  const populationSha256 = sha256Hex(sortedPopulationIds.join('\n'));
  const sample: SampleRecord = {
    id: sampleId, projectId: input.projectId, sampleType: 'STAGE4_INDEPENDENT_CORE', stage: 'STAGE_4',
    seed: drawn.value.seed, targetSize: drawn.value.targetSize, populationSize: drawn.value.populationSize,
    poolScope: effectivePoolScope, poolFrozenAt: nowIso, createdAt: nowIso,
  };
  const members: SampleMemberRecord[] = drawn.value.selectedRecordIds.map((recordId, idx) => ({
    id: nextId(deps), projectId: input.projectId, sampleId, recordId, sampleOrder: idx + 1, createdAt: nowIso,
  }));
  const pilotExcludedRecordIds = pilotExcludedRecords.map((r) => r.id);
  const manualExcludedRecordIds = Array.from(manualSet).sort();

  deps.validation.insertSampleWithMembers(input.projectId, sample, members);
  deps.appSettings?.set(snowballPreDrawBlindLockKey(input.projectId), false, nowIso);
  deps.auditEvents.insertProjectScoped(input.projectId, {
    id: nextId(deps), eventType: 'SAMPLE_DRAWN', entityType: 'sample', entityId: sample.id,
    payloadJson: JSON.stringify({
      sampleType: sample.sampleType, stage: sample.stage, seed: sample.seed,
      targetSize: sample.targetSize, populationSize: sample.populationSize,
      poolScope: effectivePoolScope, poolFrozenAt: nowIso, populationSha256,
      ...(d38 ? { confirmIncompletePool: Boolean(input.confirmIncompletePool), readinessSnapshot: d38.readiness } : {}),
      pilotExcludedRecordIds, manualExcludedRecordIds, excludedQueries: cleanQueries,
      populationRecordIds: sortedPopulationIds,
    }),
    createdAt: nowIso,
  });
  return ok({ sample, members, pilotExcludedRecordIds, manualExcludedRecordIds });
}

export function loadIndependentCoreCheckState(
  deps: ValidationUseCaseDeps & { readonly appSettings?: AppSettingsRepositoryPort },
  projectId: string,
  preloaded?: {
    readonly records: readonly CanonicalRecord[];
    readonly recordsById: ReadonlyMap<string, CanonicalRecord>;
    readonly stage4EligibleRecordIds: ReadonlySet<string>;
  }
): IndependentCoreCheckDto {
  const coreSamples = deps.validation.listSamples(projectId).filter((s) => s.sampleType === 'STAGE4_INDEPENDENT_CORE');
  const sample = coreSamples.find((s) => !s.supersededAt) ?? null;
  const supersededList = coreSamples.filter((s) => Boolean(s.supersededAt));
  let legacyPool: ReturnType<typeof listLegacyStage4Pool>;
  if (preloaded) {
    const combined = preloaded.records.filter((r) => preloaded.stage4EligibleRecordIds.has(r.id));
    const pilot = loadStage3_4PilotSample(deps, projectId);
    const pilotIdSet = new Set(pilot?.recordIds ?? []);
    legacyPool = {
      allStage4: combined,
      pilotExcludedRecords: combined.filter((r) => pilotIdSet.has(r.id)),
      eligibleNonPilot: combined.filter((r) => !pilotIdSet.has(r.id)),
    };
  } else {
    legacyPool = listLegacyStage4Pool(deps, projectId);
  }
  const listMeta = (deps.identification.listRecordMetadata ?? deps.identification.listRecords).bind(deps.identification);
  const allRecords = preloaded?.records ?? listMeta(projectId);
  const recordById = preloaded?.recordsById ?? new Map(allRecords.map((r) => [r.id, r]));
  const supersededSamples = loadSupersededIndependentCoreSummaries(deps, projectId, supersededList, allRecords);
  const blindState = resolveStage4BlindLockState(deps, projectId);
  const isD38Mode = (!sample && (blindState.preDrawLockActive || supersededList.length > 0)) || sample?.poolScope === 'OTHER_METHODS_ONLY';
  const d38 = isD38Mode ? resolveD38OtherMethodsPoolAndReadiness(deps, projectId) : null;

  if (!sample) {
    return {
      sample: null,
      defaultSeed: isD38Mode ? 'stage4-independent-core-snowball' : 'stage4-independent-core',
      poolScope: isD38Mode ? 'OTHER_METHODS_ONLY' : 'ALL_STAGE2_INCLUDES',
      poolFrozenAt: null,
      populationSha256: null,
      readiness: d38?.readiness ?? null,
      pilotExcludedCount: d38 ? d38.pilotExcludedRecords.length : legacyPool.pilotExcludedRecords.length,
      pilotExcludedRecords: (d38 ? d38.pilotExcludedRecords : legacyPool.pilotExcludedRecords).map((r) => toExcludedDto(r, 'PILOT_SAMPLE')),
      manualExcludedRecords: [],
      excludedQueries: [],
      eligibleCandidates: (d38 ? d38.eligibleRecords : legacyPool.eligibleNonPilot).map(toCandidate),
      members: [],
      activeCount: 0,
      withdrawnCount: 0,
      ineligibleActiveCount: 0,
      isBlindComplete: false,
      preDrawBlindLockActive: blindState.preDrawLockActive,
      preDrawBlindLockedCount: blindState.preDrawLockActive ? blindState.lockedRecordIds.size : 0,
      supersededSamples,
      report: null,
    };
  }

  const titleByRecordId = new Map(allRecords.map((r) => [r.id, r.title]));
  const provenance = loadIndependentCoreProvenance(deps, projectId, sample, titleByRecordId, legacyPool.pilotExcludedRecords.map((r) => r.id));
  const members = deps.validation.listSampleMembers(projectId, sample.id);
  const currentIncludeSet = new Set((d38 ? d38.eligibleRecords : legacyPool.allStage4).map((r) => r.id));
  const activeProto = selectActiveProtocolVersion(deps.protocols.listByProject(projectId));
  const codebook = (activeProto?.codebook ?? { fields: [] }) as unknown as CodebookDef;
  const { byMember } = collectCorePairs(deps, projectId, members, recordById, activeProto?.id ?? null);
  const { pairs } = collectCorePairs(deps, projectId, provenance.activeMembers, recordById, activeProto?.id ?? null);
  const isBlindComplete = !blindState.activeSampleLocked;
  const rawReport = computeIndependentCoreAgreement(codebook, pairs, provenance.activeMembers.length);
  const report = isBlindComplete ? { ...rawReport, isBlindComplete: true } : { ...rawReport, isBlindComplete: false, metrics: [], disagreements: [] };
  const anyBlindCodedOrHistory = members.some((m) => Boolean(byMember.get(m.recordId)?.human)) || provenance.withdrawals.length > 0 || provenance.replacements.length > 0;
  const eligibleCandidates = anyBlindCodedOrHistory ? [] : (d38 ? d38.eligibleRecords : legacyPool.eligibleNonPilot).map(toCandidate);
  const defaultSeed = sample.poolScope === 'OTHER_METHODS_ONLY' ? 'stage4-independent-core-snowball' : 'stage4-independent-core';

  return {
    sample,
    defaultSeed,
    poolScope: sample.poolScope ?? 'ALL_STAGE2_INCLUDES',
    poolFrozenAt: sample.poolFrozenAt ?? provenance.poolFrozenAt ?? null,
    populationSha256: provenance.populationSha256 ?? null,
    readiness: d38?.readiness ?? null,
    pilotExcludedCount: provenance.pilotExcludedRecordIds.length,
    pilotExcludedRecords: provenance.pilotExcludedRecordIds.map((id) => recordById.get(id)).filter((r): r is CanonicalRecord => Boolean(r)).map((r) => toExcludedDto(r, 'PILOT_SAMPLE')),
    manualExcludedRecords: provenance.manualExcludedRecordIds.map((id) => recordById.get(id)).filter((r): r is CanonicalRecord => Boolean(r)).map((r) => toExcludedDto(r, 'MANUAL_EXCLUSION')),
    excludedQueries: provenance.excludedQueries,
    eligibleCandidates,
    members: members.map((m) => {
      const rec = recordById.get(m.recordId);
      const pair = byMember.get(m.recordId);
      const w = provenance.withdrawnByRecordId.get(m.recordId);
      const rep = provenance.replacementByRecordId.get(m.recordId);
      return {
        sampleOrder: m.sampleOrder, recordId: m.recordId, shortId: m.recordId.slice(-8), title: rec?.title ?? m.recordId,
        authors: rec?.authors ?? '', year: rec?.year ?? null, hasBlindHumanCoding: Boolean(pair?.human),
        humanStatus: pair?.human?.status ?? null, hasAiCoding: Boolean(pair?.ai),
        drawStatus: w ? 'WITHDRAWN_INELIGIBLE' : 'ACTIVE', isCurrentStage2Include: currentIncludeSet.has(m.recordId),
        drawnAt: m.createdAt, withdrawnReason: w?.reason ?? null, withdrawnAt: w?.withdrawnAt ?? null,
        replacesSampleOrder: rep?.replacesSampleOrder ?? null, replacesRecordId: rep?.replacesRecordId ?? null,
        replacementReason: rep?.reason ?? null, replacementPopulationSource: rep?.populationSource ?? null,
      };
    }),
    activeCount: provenance.activeMembers.length,
    withdrawnCount: provenance.withdrawals.length,
    ineligibleActiveCount: provenance.activeMembers.filter((m) => !currentIncludeSet.has(m.recordId)).length,
    isBlindComplete,
    preDrawBlindLockActive: false,
    preDrawBlindLockedCount: 0,
    supersededSamples,
    report,
  };
}
