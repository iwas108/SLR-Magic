import path from 'node:path';
import type {
  ClockPort,
  CodingRepositoryPort,
  FulltextRepositoryPort,
  IdentificationRepositoryPort,
  ProjectRepositoryPort,
  ProtocolRepositoryPort,
  ScreeningRepositoryPort,
} from '@/application/ports';
import type { FileDerivativesRepositoryPort } from '@/application/ports/file-derivatives-ports';
import { selectCodingOfRecordByRecordId } from '@/domain/coding/queue-filters';
import type { CodebookDef } from '@/domain/coding/validate';
import { selectActiveFileForRecord } from '@/domain/fulltext/active-file-selection';
import type { StoredFile } from '@/domain/fulltext/fulltext-rules';
import {
  OPTIMIZATION_TARGET_BYTES,
  PRE_SEND_MAX_BYTES,
  type FileDerivativeRecord,
} from '@/domain/fulltext/pdf-optimization';
import type { FileCheckDecisionRecord } from '@/domain/fulltext/pdf-checks';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import {
  buildVerificationPack,
  normalizePdfStoredPath,
  type VerificationPackDocument,
} from '@/domain/reporting/verification-pack';
import {
  buildVerificationPackDecisionsSince,
  resolveDecisionsSinceCutoff,
} from '@/domain/reporting/verification-pack-decisions';
import { buildVerificationPackTiebreakCheck } from '@/domain/reporting/verification-pack-tiebreak';
import type {
  VerificationPackDecisionsSinceDocument,
  VerificationPackTiebreakCheckDocument,
} from '@/domain/reporting/verification-pack-types';
import { computeEffectiveScreeningStatus } from '@/domain/screening/effective-status';
import type { StageResult } from '@/domain/screening/types';
import { err, ok, type Result } from '@/domain/shared/result';
import { resolveStageSourceVersion } from './protocol-lineage-use-cases';
import {
  resolveStage4BlindLockState,
  type BlindLockDeps,
} from './independent-core-blindness';
import { listStage4IncludedCanonicalRecords } from './run-stage-helper';
import { indexByRecord } from './validation-workbench-helper';

export interface VerificationPackDeps {
  readonly clock: ClockPort;
  readonly projects: ProjectRepositoryPort;
  readonly protocols: ProtocolRepositoryPort;
  readonly identification: IdentificationRepositoryPort;
  readonly screening: ScreeningRepositoryPort;
  readonly fulltexts: FulltextRepositoryPort;
  readonly fileDerivatives?: FileDerivativesRepositoryPort;
  readonly coding: CodingRepositoryPort;
  readonly validation?: BlindLockDeps['validation'];
  readonly auditEvents?: BlindLockDeps['auditEvents'];
  readonly appSettings?: BlindLockDeps['appSettings'];
}

export interface VerificationPackWriterOutput {
  readonly outputDir: string;
  readonly relativeOutputDir: string;
  readonly files: readonly [
    'includes.json',
    'includes.csv',
    'decisions_since.json',
    'decisions_since.csv',
    'tiebreak_check.json',
  ];
}

export type VerificationPackWriter = (params: {
  readonly dateStamp: string;
  readonly includesJson: string;
  readonly includesCsv: string;
  readonly decisionsSinceJson: string;
  readonly decisionsSinceCsv: string;
  readonly tiebreakCheckJson: string;
  readonly exportsRootDir?: string;
}) => VerificationPackWriterOutput;

export function generateVerificationPack(
  deps: VerificationPackDeps,
  projectId: string,
  options?: { readonly protocolVersionId?: string; readonly since?: string }
): Result<{
  readonly document: VerificationPackDocument;
  readonly includesJson: string;
  readonly includesCsv: string;
  readonly decisionsSinceDocument: VerificationPackDecisionsSinceDocument;
  readonly decisionsSinceJson: string;
  readonly decisionsSinceCsv: string;
  readonly tiebreakCheckDocument: VerificationPackTiebreakCheckDocument;
  readonly tiebreakCheckJson: string;
}> {
  if (!deps.projects.findById(projectId)) {
    return err('NOT_FOUND', `Project '${projectId}' was not found.`);
  }
  const exportedAt = deps.clock.nowIso();
  const cutoff = resolveDecisionsSinceCutoff(exportedAt, options?.since);
  if (!cutoff.ok) return cutoff;

  const protocols = deps.protocols.listByProject(projectId);
  const activeProtocol = selectActiveProtocolVersion(protocols, options?.protocolVersionId);
  const protocolById = new Map(protocols.map((p) => [p.id, p]));
  const baseCodebook = (activeProtocol?.codebook ?? { fields: [] }) as unknown as CodebookDef;

  const allCanonicalRecords = deps.identification
    .listRecords(projectId)
    .filter((r) => r.canonicalIntoId === null);
  const includedRecords = listStage4IncludedCanonicalRecords(deps, projectId, {
    protocolVersionId: activeProtocol?.id,
    requireActiveFile: false,
  });

  const s2SourceId = resolveStageSourceVersion(
    deps.protocols,
    projectId,
    activeProtocol?.id ?? '',
    'STAGE_2'
  ).sourceVersionId;
  const s2ResByRec = indexByRecord(deps.screening.listStageResults(projectId, 'STAGE_2', s2SourceId));
  const s2AllResByRec = indexByRecord(
    deps.screening.listAllStageResultsAcrossVersions(projectId, 'STAGE_2', false)
  );
  const s2HumByRec = indexByRecord(deps.screening.listHumanDecisions(projectId, 'STAGE_2'));

  const codingByRec = selectCodingOfRecordByRecordId(
    deps.coding.listAll(projectId),
    activeProtocol?.id ?? null
  );

  const filesByRecord = new Map<string, StoredFile[]>();
  for (const f of deps.fulltexts.listFiles(projectId)) {
    const list = filesByRecord.get(f.recordId) ?? [];
    list.push(f);
    filesByRecord.set(f.recordId, list);
  }
  const latestDecisionByFile = new Map<string, FileCheckDecisionRecord>();
  for (const d of deps.fulltexts.listFileCheckDecisions(projectId)) {
    latestDecisionByFile.set(d.fileId, d);
  }
  const confirmedDerivativeByKey = new Map<string, FileDerivativeRecord>();
  for (const d of deps.fileDerivatives?.listDerivativesByProject(projectId) ?? []) {
    if (
      d.status !== 'CONFIRMED' ||
      !d.derivedRelPath ||
      !d.derivedSha256 ||
      typeof d.derivedSizeBytes !== 'number' ||
      d.derivedSizeBytes > OPTIMIZATION_TARGET_BYTES
    ) {
      continue;
    }
    const key = `${d.originalFileId}:${d.originalSha256}`;
    const prev = confirmedDerivativeByKey.get(key);
    if (!prev || d.createdAt > prev.createdAt) {
      confirmedDerivativeByKey.set(key, d);
    }
  }

  const lockedRecordIds = resolveStage4BlindLockState(deps, projectId).lockedRecordIds;

  const recordInputs = includedRecords.map((record) => {
    const srList = s2ResByRec.get(record.id) ?? s2AllResByRec.get(record.id) ?? [];
    const stage2Status = computeEffectiveScreeningStatus({
      recordId: record.id,
      stageResults: srList as StageResult[],
      humanDecisions: s2HumByRec.get(record.id) ?? [],
    });
    const isBlindLocked = lockedRecordIds.has(record.id);
    const codingRecord = isBlindLocked ? null : (codingByRec.get(record.id) ?? null);
    const recProto = codingRecord?.protocolVersionId
      ? protocolById.get(codingRecord.protocolVersionId)
      : activeProtocol;
    const codebook = (recProto?.codebook ?? baseCodebook) as unknown as CodebookDef;
    const activeFile = selectActiveFileForRecord({
      recordId: record.id,
      files: filesByRecord.get(record.id) ?? [],
      getFileDecision: (fileId) => latestDecisionByFile.get(fileId) ?? null,
    });
    const pdfFilename = activeFile
      ? (activeFile.fileName || path.basename(activeFile.relativePath))
      : null;
    const originalStoredPath = activeFile
      ? normalizePdfStoredPath(activeFile.relativePath)
      : null;
    const confirmedDeriv =
      activeFile && activeFile.sizeBytes > PRE_SEND_MAX_BYTES
        ? confirmedDerivativeByKey.get(`${activeFile.id}:${activeFile.fileSha256}`) ?? null
        : null;
    const pdfStoredPath = confirmedDeriv?.derivedRelPath
      ? normalizePdfStoredPath(confirmedDeriv.derivedRelPath)
      : originalStoredPath;
    const pdfOriginalPath = confirmedDeriv?.derivedRelPath ? originalStoredPath : null;

    return {
      record,
      stage2Status,
      codingRecord,
      ...(isBlindLocked ? { stage4BlindLocked: true } : {}),
      codebook,
      pdfFilename,
      pdfStoredPath,
      pdfOriginalPath,
    };
  });

  const pack = buildVerificationPack({
    projectId,
    exportedAt,
    protocolVersionId: activeProtocol?.id ?? null,
    protocolSemver: activeProtocol?.semver ?? null,
    records: recordInputs,
  });
  const decisionHistoryInputs = allCanonicalRecords
    .map((record) => ({
      record,
      stageResults: (s2ResByRec.get(record.id) ?? s2AllResByRec.get(record.id) ?? []) as StageResult[],
      humanDecisions: s2HumByRec.get(record.id) ?? [],
    }))
    .filter((entry) => entry.stageResults.length > 0 || entry.humanDecisions.length > 0);
  const decisionsPack = buildVerificationPackDecisionsSince({
    projectId,
    exportedAt,
    protocolVersionId: activeProtocol?.id ?? null,
    protocolSemver: activeProtocol?.semver ?? null,
    sinceDate: cutoff.value.sinceDate,
    sinceIso: cutoff.value.sinceIso,
    sinceMs: cutoff.value.sinceMs,
    records: decisionHistoryInputs,
  });
  const tiebreakPack = buildVerificationPackTiebreakCheck({
    projectId,
    exportedAt,
    protocolVersionId: activeProtocol?.id ?? null,
    protocolSemver: activeProtocol?.semver ?? null,
    records: decisionHistoryInputs,
  });

  return ok({
    ...pack,
    decisionsSinceDocument: decisionsPack.document,
    decisionsSinceJson: decisionsPack.decisionsSinceJson,
    decisionsSinceCsv: decisionsPack.decisionsSinceCsv,
    tiebreakCheckDocument: tiebreakPack.document,
    tiebreakCheckJson: tiebreakPack.tiebreakCheckJson,
  });
}

export function exportVerificationPackToDisk(
  deps: VerificationPackDeps,
  projectId: string,
  writeFiles: VerificationPackWriter,
  options?: { readonly protocolVersionId?: string; readonly exportsRootDir?: string; readonly since?: string }
): Result<VerificationPackWriterOutput & {
  readonly includedCount: number;
  readonly decisionsSinceCount: number;
  readonly tiebreakTiedCount: number;
  readonly tiebreakDifferingCount: number;
  readonly sinceDate: string;
  readonly sinceIso: string;
  readonly exportedAt: string;
}> {
  const generated = generateVerificationPack(deps, projectId, {
    protocolVersionId: options?.protocolVersionId,
    since: options?.since,
  });
  if (!generated.ok) return generated;

  const dateStamp = generated.value.document.exported_at.slice(0, 10);
  const written = writeFiles({
    dateStamp,
    includesJson: generated.value.includesJson,
    includesCsv: generated.value.includesCsv,
    decisionsSinceJson: generated.value.decisionsSinceJson,
    decisionsSinceCsv: generated.value.decisionsSinceCsv,
    tiebreakCheckJson: generated.value.tiebreakCheckJson,
    exportsRootDir: options?.exportsRootDir,
  });

  return ok({
    ...written,
    includedCount: generated.value.document.included_count,
    decisionsSinceCount: generated.value.decisionsSinceDocument.changed_count,
    tiebreakTiedCount: generated.value.tiebreakCheckDocument.tied_record_count,
    tiebreakDifferingCount: generated.value.tiebreakCheckDocument.differing_status_count,
    sinceDate: generated.value.decisionsSinceDocument.since_date,
    sinceIso: generated.value.decisionsSinceDocument.since_iso,
    exportedAt: generated.value.document.exported_at,
  });
}
