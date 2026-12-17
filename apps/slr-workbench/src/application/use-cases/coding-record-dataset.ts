import type {
  AppSettingsRepositoryPort,
  AuditEventRepositoryPort,
  ClockPort,
  FulltextRepositoryPort,
  IdentificationRepositoryPort,
  ProtocolRepositoryPort,
  ScreeningRepositoryPort,
} from '@/application/ports';
import type { EnabledStagesConfig } from '@/domain/project/workflow-config';
import { projectWorkflowConfigKey } from './project-workflow-use-cases';
import type { CodingRepositoryPort } from '@/application/ports/coding-ports';
import type { CanonicalRecord } from '@/domain/identification/types';
import type { CodingExportPaperRecord } from '@/domain/coding/exports';
import { selectCodingOfRecordByRecordId } from '@/domain/coding/queue-filters';
import type { CoderType, CodingRecordEntity } from '@/domain/coding/types';
import type { CodebookDef } from '@/domain/coding/validate';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import { computeEffectiveScreeningStatus, isStage2IncludedFinal } from '@/domain/screening/effective-status';
import { resolveStage4BlindLockState, type BlindLockDeps, type Stage4BlindLockState } from './independent-core-blindness';
import { resolveStageSourceVersion } from './protocol-lineage-use-cases';
import { listStage4IncludedCanonicalRecords } from './run-stage-helper';
import { indexByRecord } from './validation-workbench-helper';

export interface CodingDatasetDeps {
  readonly clock: ClockPort;
  readonly protocols: ProtocolRepositoryPort;
  readonly identification: IdentificationRepositoryPort;
  readonly coding: CodingRepositoryPort;
  readonly auditEvents: AuditEventRepositoryPort;
  readonly screening: ScreeningRepositoryPort;
  readonly fulltexts: FulltextRepositoryPort;
}

export type CodingDatasetDepsWithLock = CodingDatasetDeps & Partial<BlindLockDeps> & {
  readonly appSettings?: AppSettingsRepositoryPort;
};

export interface LoadedCodingPaperItem {
  readonly codingRecord: CodingRecordEntity;
  readonly exportRecord: CodingExportPaperRecord;
  readonly recordId: string;
  readonly shortId: string;
  readonly citationKey: string;
  readonly title: string;
  readonly year: number | null;
  readonly coderType: CoderType;
  readonly companionRecordIds: readonly string[];
}

export interface LoadedCodingDataset {
  readonly activeProtocolId: string | null;
  readonly stage4ProtocolId: string | null;
  readonly codebook: CodebookDef;
  readonly blindLockState: Stage4BlindLockState;
  readonly items: readonly LoadedCodingPaperItem[];
  readonly exportRecords: readonly CodingExportPaperRecord[];
}

export function loadCodingOfRecordDataset(
  deps: CodingDatasetDepsWithLock,
  projectId: string,
  protocolVersionId?: string
): LoadedCodingDataset {
  const blindLockState = resolveStage4BlindLockState(deps, projectId);
  const lockedIds = blindLockState.lockedRecordIds;
  const currentRecords = deps.coding.listAllCurrent(projectId);
  const protocols = deps.protocols.listByProject(projectId);
  const activeProto = selectActiveProtocolVersion(protocols, protocolVersionId);
  const s4PvId = activeProto
    ? resolveStageSourceVersion(deps.protocols, projectId, activeProto.id, 'STAGE_4').sourceVersionId
    : null;
  const stage4ProtocolId = s4PvId ?? activeProto?.id ?? null;

  if (currentRecords.length === 0) {
    const fallbackCodebook = protocols[protocols.length - 1]?.codebook as unknown as CodebookDef | undefined;
    return {
      activeProtocolId: activeProto?.id ?? null,
      stage4ProtocolId,
      codebook: { version: fallbackCodebook?.version ?? '2.0.0', fields: [] },
      blindLockState,
      items: [],
      exportRecords: [],
    };
  }

  const candidateIds = Array.from(
    new Set(currentRecords.filter((r) => !lockedIds.has(r.recordId)).map((r) => r.recordId))
  );
  if (candidateIds.length === 0) {
    const fallbackCodebook = protocols[protocols.length - 1]?.codebook as unknown as CodebookDef | undefined;
    return {
      activeProtocolId: activeProto?.id ?? null,
      stage4ProtocolId,
      codebook: { version: fallbackCodebook?.version ?? '2.0.0', fields: [] },
      blindLockState,
      items: [],
      exportRecords: [],
    };
  }

  let idRecords: readonly CanonicalRecord[];
  let eligibleRecordIds: Set<string>;
  const companionsByPrimary = new Map<string, Array<{ id: string; doi: string | null }>>();
  const canTarget =
    deps.identification.listRecordsByIds &&
    deps.identification.listCompanionRecordsByPrimaryIds &&
    deps.screening.listStageResultsSummaryForRecords &&
    deps.screening.listHumanDecisionsForRecords;

  if (canTarget) {
    const s1SourceId = resolveStageSourceVersion(deps.protocols, projectId, activeProto?.id ?? '', 'STAGE_1').sourceVersionId;
    const s2SourceId = resolveStageSourceVersion(deps.protocols, projectId, activeProto?.id ?? '', 'STAGE_2').sourceVersionId;
    const targetRecs = deps.identification.listRecordsByIds!(projectId, candidateIds);
    const s1ResByRec = indexByRecord(deps.screening.listStageResultsSummaryForRecords!(projectId, 'STAGE_1', candidateIds, s1SourceId));
    const s1HumByRec = indexByRecord(deps.screening.listHumanDecisionsForRecords!(projectId, 'STAGE_1', candidateIds));
    const s2ResByRec = indexByRecord(deps.screening.listStageResultsSummaryForRecords!(projectId, 'STAGE_2', candidateIds, s2SourceId));
    const s2HumByRec = indexByRecord(deps.screening.listHumanDecisionsForRecords!(projectId, 'STAGE_2', candidateIds));
    const EMPTY: never[] = [];
    const stage2Enabled = deps.appSettings?.get<{ enabledStages?: EnabledStagesConfig }>(projectWorkflowConfigKey(projectId))?.enabledStages?.stage2 !== false;
    eligibleRecordIds = new Set<string>();
    for (const rec of targetRecs) {
      if (rec.canonicalIntoId !== null) continue;
      if (rec.primaryStudyRecordId !== null && rec.primaryStudyRecordId !== undefined) continue;
      const s1 = computeEffectiveScreeningStatus({ recordId: rec.id, stageResults: s1ResByRec.get(rec.id) ?? EMPTY, humanDecisions: s1HumByRec.get(rec.id) ?? EMPTY });
      if (s1.effectiveDecision !== 'INCLUDE') continue;
      if (!stage2Enabled) {
        eligibleRecordIds.add(rec.id);
        continue;
      }
      const s2 = computeEffectiveScreeningStatus({ recordId: rec.id, stageResults: s2ResByRec.get(rec.id) ?? EMPTY, humanDecisions: s2HumByRec.get(rec.id) ?? EMPTY });
      if (isStage2IncludedFinal(s2)) eligibleRecordIds.add(rec.id);
    }
    idRecords = targetRecs;
    const eligibleArr = Array.from(eligibleRecordIds);
    for (const comp of deps.identification.listCompanionRecordsByPrimaryIds!(projectId, eligibleArr)) {
      if (!comp.primaryStudyRecordId) continue;
      const list = companionsByPrimary.get(comp.primaryStudyRecordId) ?? [];
      list.push({ id: comp.id, doi: comp.doi });
      companionsByPrimary.set(comp.primaryStudyRecordId, list);
    }
  } else {
    const eligible = listStage4IncludedCanonicalRecords(deps, projectId, { requireActiveFile: false });
    eligibleRecordIds = new Set(eligible.map((r) => r.id));
    const listMeta = (deps.identification.listRecordMetadata ?? deps.identification.listRecords).bind(deps.identification);
    idRecords = listMeta(projectId);
    for (const r of idRecords) {
      if (r.primaryStudyRecordId) {
        const list = companionsByPrimary.get(r.primaryStudyRecordId) ?? [];
        list.push({ id: r.id, doi: r.doi });
        companionsByPrimary.set(r.primaryStudyRecordId, list);
      }
    }
  }

  const selectedByRecord = selectCodingOfRecordByRecordId(
    currentRecords.filter((r) => eligibleRecordIds.has(r.recordId) && !lockedIds.has(r.recordId)),
    stage4ProtocolId
  );
  const filteredRecords = Array.from(selectedByRecord.values());
  const recordById = new Map(idRecords.map((r) => [r.id, r]));
  const keyMap = new Map<string, string>();
  for (const r of idRecords) {
    keyMap.set(r.id, r.dbRecordId ?? r.id);
  }

  const protoById = new Map(protocols.map((p) => [p.id, p]));
  const fieldMap = new Map<string, CodebookDef['fields'][number]>();
  let resolvedCodebookVersion: string | undefined;
  for (const r of filteredRecords) {
    const proto = r.protocolVersionId ? protoById.get(r.protocolVersionId) : null;
    if (r.protocolVersionId && !proto) {
      throw new Error(`Protocol version ${r.protocolVersionId} not found for record ${r.recordId}`);
    }
    if (proto) {
      const cb = (proto.codebook ?? { fields: [] }) as unknown as CodebookDef;
      if (!resolvedCodebookVersion && cb.version) {
        resolvedCodebookVersion = cb.version;
      }
      for (const f of cb.fields ?? []) {
        if (!fieldMap.has(f.id)) fieldMap.set(f.id, f);
      }
    }
  }
  const fallbackCodebook = protocols[protocols.length - 1]?.codebook as unknown as CodebookDef | undefined;
  const codebook: CodebookDef = {
    version: resolvedCodebookVersion ?? fallbackCodebook?.version ?? '2.0.0', // invariant-ok: fallback codebook version when no valid coding rows remain
    fields: Array.from(fieldMap.values()),
  };

  const items: LoadedCodingPaperItem[] = filteredRecords.map((r) => {
    const comps = companionsByPrimary.get(r.recordId) ?? [];
    const compIds = comps.map((c) => c.id);
    const idRec = recordById.get(r.recordId);
    const citationKey = keyMap.get(r.recordId) ?? r.recordId;
    const exportRecord: CodingExportPaperRecord = {
      recordId: r.recordId,
      bibtexKey: citationKey,
      companionRecordIds: compIds,
      companionDois: comps.map((c) => c.doi).filter((d): d is string => Boolean(d)),
      coderType: r.coderType,
      codebookVersion: r.protocolVersionId ? r.codebookVersion : 'protocol version not recorded',
      payload: r.payload,
      derived: r.derived,
    };
    return {
      codingRecord: r,
      exportRecord,
      recordId: r.recordId,
      shortId: r.recordId.slice(-8),
      citationKey,
      title: idRec?.title ?? r.recordId,
      year: idRec?.year ?? null,
      coderType: r.coderType,
      companionRecordIds: compIds,
    };
  });

  return {
    activeProtocolId: activeProto?.id ?? null,
    stage4ProtocolId,
    codebook,
    blindLockState,
    items,
    exportRecords: items.map((i) => i.exportRecord),
  };
}
