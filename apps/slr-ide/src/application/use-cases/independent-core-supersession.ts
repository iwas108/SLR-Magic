import { isBlindCoreCodingRole, type CodingRecordEntity } from '@/domain/coding/types';
import type { CodebookDef } from '@/domain/coding/validate';
import type { CanonicalRecord } from '@/domain/identification/types';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import {
  computeIndependentCoreAgreement,
  type IndependentCorePairInput,
} from '@/domain/validation/independent-core-check';
import type {
  SampleMemberRecord,
  SampleRecord,
  SupersededIndependentCoreSampleSummary,
} from '@/domain/validation/types';
import { snowballPreDrawBlindLockKey } from './independent-core-blindness';
import {
  loadIndependentCoreProvenance,
  type IndependentCoreProvenance,
} from './independent-core-provenance';
import type { AppSettingsRepositoryPort } from '../ports';
import type { ValidationUseCaseDeps } from './validation-dto';

export interface FrozenCodingPairSnapshot {
  readonly recordId: string;
  readonly sampleOrder: number;
  readonly humanCodingId: string | null;
  readonly aiCodingId: string | null;
}

export function collectCorePairs(
  deps: Pick<ValidationUseCaseDeps, 'coding'>,
  projectId: string,
  members: readonly SampleMemberRecord[],
  recordById: ReadonlyMap<string, CanonicalRecord>,
  activeProtocolId: string | null
): {
  readonly pairs: IndependentCorePairInput[];
  readonly byMember: ReadonlyMap<string, { readonly ai?: CodingRecordEntity; readonly human?: CodingRecordEntity }>;
} {
  const memberSet = new Set(members.map((m) => m.recordId));
  const byRecord = new Map<string, { ai?: CodingRecordEntity; human?: CodingRecordEntity }>();
  for (const rec of deps.coding.listAll(projectId)) {
    if (!memberSet.has(rec.recordId) || rec.supersededBy !== null) continue;
    if (activeProtocolId && rec.protocolVersionId && rec.protocolVersionId !== activeProtocolId) continue;
    if (rec.status === 'INVALID') continue;
    const entry = byRecord.get(rec.recordId) ?? {};
    if (rec.coderType === 'AI' && rec.status !== 'INCOMPLETE' && !isBlindCoreCodingRole(rec.codingRole)) {
      if (!entry.ai || rec.createdAt > entry.ai.createdAt) entry.ai = rec;
    } else if (rec.coderType === 'HUMAN' && isBlindCoreCodingRole(rec.codingRole)) {
      if (!entry.human || rec.createdAt > entry.human.createdAt) entry.human = rec;
    }
    byRecord.set(rec.recordId, entry);
  }
  const pairs: IndependentCorePairInput[] = [];
  for (const m of members) {
    const entry = byRecord.get(m.recordId);
    if (!entry?.ai || !entry?.human) continue;
    pairs.push({
      recordId: m.recordId,
      recordTitle: recordById.get(m.recordId)?.title ?? '',
      humanCodingId: entry.human.id,
      humanCreatedAt: entry.human.createdAt,
      humanStatus: entry.human.status,
      humanPayload: entry.human.payload,
      aiCodingId: entry.ai.id,
      aiCreatedAt: entry.ai.createdAt,
      aiPayload: entry.ai.payload,
    });
  }
  return { pairs, byMember: byRecord };
}

export function supersedeIndependentCoreSample(
  deps: ValidationUseCaseDeps & { readonly appSettings?: AppSettingsRepositoryPort },
  input: {
    readonly projectId: string;
    readonly decisionId?: string;
    readonly reason: string;
    readonly enablePreDrawLock?: boolean;
  }
): Result<{
  readonly sample: SampleRecord;
  readonly supersededAt: string;
  readonly preDrawBlindLockActive: boolean;
  readonly frozenPairsCount: number;
}> {
  if (!deps.projects.findById(input.projectId)) {
    return err('NOT_FOUND', `Project '${input.projectId}' was not found.`);
  }
  const reason = input.reason.trim();
  if (!reason) {
    return err('VALIDATION_ERROR', 'Supersession reason is required.');
  }
  const sample = deps.validation
    .listSamples(input.projectId)
    .find((s) => s.sampleType === 'STAGE4_INDEPENDENT_CORE' && !s.supersededAt);
  if (!sample) {
    return err('NOT_FOUND', 'No active Stage 4 independent core-field sample found to supersede.');
  }
  if (!deps.validation.markSampleSuperseded) {
    return err('VALIDATION_ERROR', 'Validation repository does not support superseding samples.');
  }

  const allRecords = deps.identification.listRecords(input.projectId);
  const recordById = new Map(allRecords.map((r) => [r.id, r]));
  const titleMap = new Map(allRecords.map((r) => [r.id, r.title]));
  const provenance = loadIndependentCoreProvenance(deps, input.projectId, sample, titleMap);
  const activeProtoId = selectActiveProtocolVersion(deps.protocols.listByProject(input.projectId))?.id ?? null;
  const { byMember } = collectCorePairs(deps, input.projectId, provenance.activeMembers, recordById, activeProtoId);

  const frozenMemberCodingPairs: FrozenCodingPairSnapshot[] = provenance.activeMembers.map((m) => {
    const entry = byMember.get(m.recordId);
    return {
      recordId: m.recordId,
      sampleOrder: m.sampleOrder,
      humanCodingId: entry?.human?.id ?? null,
      aiCodingId: entry?.ai?.id ?? null,
    };
  });

  const decisionId = (input.decisionId?.trim() || 'D38');
  const nowIso = deps.clock.nowIso();
  deps.validation.markSampleSuperseded(input.projectId, sample.id, {
    supersededAt: nowIso,
    supersededReason: reason,
    supersededByDecision: decisionId,
  });

  deps.auditEvents.insertProjectScoped(input.projectId, {
    id: generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10)),
    eventType: 'SAMPLE_SUPERSEDED',
    entityType: 'sample',
    entityId: sample.id,
    payloadJson: JSON.stringify({
      sampleId: sample.id,
      seed: sample.seed,
      decisionId,
      reason,
      supersededAt: nowIso,
      poolScope: sample.poolScope ?? 'ALL_STAGE2_INCLUDES',
      frozenMemberCodingPairs,
    }),
    createdAt: nowIso,
  });

  const preDrawBlindLockActive = input.enablePreDrawLock !== false;
  if (preDrawBlindLockActive) {
    deps.appSettings?.set(snowballPreDrawBlindLockKey(input.projectId), true, nowIso);
  }

  const updatedSample: SampleRecord = {
    ...sample,
    supersededAt: nowIso,
    supersededReason: reason,
    supersededByDecision: decisionId,
  };
  return ok({
    sample: updatedSample,
    supersededAt: nowIso,
    preDrawBlindLockActive,
    frozenPairsCount: frozenMemberCodingPairs.filter((p) => p.humanCodingId && p.aiCodingId).length,
  });
}

export function collectFrozenPairsForSupersededSample(
  deps: Pick<ValidationUseCaseDeps, 'coding'>,
  projectId: string,
  sample: SampleRecord,
  provenance: IndependentCoreProvenance,
  recordById: ReadonlyMap<string, CanonicalRecord>
): {
  readonly pairs: IndependentCorePairInput[];
  readonly byMember: ReadonlyMap<string, { readonly ai?: CodingRecordEntity; readonly human?: CodingRecordEntity }>;
} {
  const allCoding = deps.coding.listAll(projectId);
  const codingById = new Map(allCoding.map((c) => [c.id, c]));
  const byMember = new Map<string, { ai?: CodingRecordEntity; human?: CodingRecordEntity }>();
  const frozenList = provenance.frozenMemberCodingPairs;

  if (frozenList && frozenList.length > 0) {
    for (const snap of frozenList) {
      const human = snap.humanCodingId ? codingById.get(snap.humanCodingId) : undefined;
      const ai = snap.aiCodingId ? codingById.get(snap.aiCodingId) : undefined;
      byMember.set(snap.recordId, { ai, human });
    }
  } else {
    const cutoff = sample.supersededAt ?? sample.createdAt;
    const memberSet = new Set(provenance.activeMembers.map((m) => m.recordId));
    for (const rec of allCoding) {
      if (!memberSet.has(rec.recordId) || rec.createdAt > cutoff || rec.status === 'INVALID') continue;
      const entry = byMember.get(rec.recordId) ?? {};
      if (rec.coderType === 'AI' && rec.status !== 'INCOMPLETE' && !isBlindCoreCodingRole(rec.codingRole)) {
        if (!entry.ai || rec.createdAt > entry.ai.createdAt) entry.ai = rec;
      } else if (rec.coderType === 'HUMAN') {
        const pickBlind = isBlindCoreCodingRole(rec.codingRole);
        const curBlind = entry.human ? isBlindCoreCodingRole(entry.human.codingRole) : false;
        if (!entry.human || (pickBlind && !curBlind) || (pickBlind === curBlind && rec.createdAt > entry.human.createdAt)) entry.human = rec;
      }
      byMember.set(rec.recordId, entry);
    }
  }

  const pairs: IndependentCorePairInput[] = [];
  for (const m of provenance.activeMembers) {
    const entry = byMember.get(m.recordId);
    if (!entry?.ai || !entry?.human) continue;
    pairs.push({
      recordId: m.recordId,
      recordTitle: recordById.get(m.recordId)?.title ?? '',
      humanCodingId: entry.human.id,
      humanCreatedAt: entry.human.createdAt,
      humanStatus: entry.human.status,
      humanPayload: entry.human.payload,
      aiCodingId: entry.ai.id,
      aiCreatedAt: entry.ai.createdAt,
      aiPayload: entry.ai.payload,
    });
  }
  return { pairs, byMember };
}

export function loadSupersededIndependentCoreSummaries(
  deps: Pick<ValidationUseCaseDeps, 'auditEvents' | 'validation' | 'coding' | 'protocols'>,
  projectId: string,
  supersededSamples: readonly SampleRecord[],
  allRecords: readonly CanonicalRecord[]
): SupersededIndependentCoreSampleSummary[] {
  if (supersededSamples.length === 0) return [];
  const recordById = new Map(allRecords.map((r) => [r.id, r]));
  const titleByRecordId = new Map(allRecords.map((r) => [r.id, r.title]));
  const activeProto = selectActiveProtocolVersion(deps.protocols.listByProject(projectId));
  const codebook = (activeProto?.codebook ?? { fields: [] }) as unknown as CodebookDef;

  return supersededSamples.map((s) => {
    const members = deps.validation.listSampleMembers(projectId, s.id);
    const provenance = loadIndependentCoreProvenance(deps, projectId, s, titleByRecordId);
    const { pairs, byMember } = collectFrozenPairsForSupersededSample(
      deps,
      projectId,
      s,
      provenance,
      recordById
    );
    const report = computeIndependentCoreAgreement(codebook, pairs, provenance.activeMembers.length);

    return {
      id: s.id,
      seed: s.seed,
      targetSize: s.targetSize,
      populationSize: s.populationSize,
      poolScope: s.poolScope ?? 'ALL_STAGE2_INCLUDES',
      createdAt: s.createdAt,
      supersededAt: s.supersededAt ?? s.createdAt,
      supersededByDecision: s.supersededByDecision ?? null,
      supersededReason: s.supersededReason ?? null,
      activeCount: provenance.activeMembers.length,
      withdrawnCount: provenance.withdrawals.length,
      pairedPapers: report.pairedPapers,
      members: members.map((m) => {
        const rec = recordById.get(m.recordId);
        const pair = byMember.get(m.recordId);
        const w = provenance.withdrawnByRecordId.get(m.recordId);
        const rep = provenance.replacementByRecordId.get(m.recordId);
        return {
          sampleOrder: m.sampleOrder,
          recordId: m.recordId,
          shortId: m.recordId.slice(-8),
          title: rec?.title ?? m.recordId,
          authors: rec?.authors ?? '',
          year: rec?.year ?? null,
          hasBlindHumanCoding: Boolean(pair?.human),
          humanStatus: pair?.human?.status ?? null,
          hasAiCoding: Boolean(pair?.ai),
          drawStatus: w ? 'WITHDRAWN_INELIGIBLE' : 'ACTIVE',
          isCurrentStage2Include: false,
          drawnAt: m.createdAt,
          withdrawnReason: w?.reason ?? null,
          withdrawnAt: w?.withdrawnAt ?? null,
          replacesSampleOrder: rep?.replacesSampleOrder ?? null,
          replacesRecordId: rep?.replacesRecordId ?? null,
          replacementReason: rep?.reason ?? null,
          replacementPopulationSource: rep?.populationSource ?? null,
        };
      }),
    };
  });
}
