import {
  generateCodingLongCsv,
  generateCodingWideCsv,
  generateEvidenceSupplementCsv,
} from '@/domain/coding/exports';
import { countCsvDataRows, PRISMA_COUNTS_CSV_ROW_COUNT } from '@/domain/reporting/additional-exports';
import { computePrisma2020Flow } from '@/domain/reporting/prisma-flow';
import { buildProtocolFilesPackage } from '@/domain/reporting/protocol-files-export';
import type { ExportCountEntry, ReportExportCountsDto } from '@/domain/reporting/types';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import { err, ok, type Result } from '@/domain/shared/result';
import type { CodingAmendmentDepsWithLock } from './coding-amendment-use-cases';
import { loadCodingOfRecordDataset } from './coding-record-dataset';
import { exportStage4PilotAgreementCsv, type CodingCheckExportDeps } from './coding-check-export-use-case';
import { resolveStage4BlindLockState, type BlindLockDeps } from './independent-core-blindness';
import { exportIndependentCoreAgreementCsv } from './independent-core-export-use-case';
import type { ReportingExportSnapshot } from '@/application/ports/reporting-ports';
import { getPerfCacheRegistry } from './perf-cache-registry';
import { getOrCreateSharedSnapshot } from './reporting-read-cache';
import { resolveStageSourceVersion } from './protocol-lineage-use-cases';
import type { LoadedCodingDataset } from './coding-record-dataset';
import type { ValidationWorkbenchDto } from './validation-dto';
import {
  exportDecisionsLog,
  exportFulltextExclusions,
  exportIncludedStudies,
  exportRetrievalLog,
} from './reporting-additional-exports-use-cases';
import {
  exportDeduplicationLog,
  exportEvidenceQuotes,
  exportRmnSynthesis,
  exportScreeningLong,
  exportSearchAndImportLog,
  exportValidationResults,
  type ReportingUseCaseDeps,
} from './reporting-use-cases';
import type { ScreeningUseCaseDeps } from './screening-dto';
import type { ValidationUseCaseDeps } from './validation-dto';

export type { ExportCountEntry, ReportExportCountsDto };

const EXPORT_COUNTS_CACHE_LIMIT = 32;
const { exportCountsCache } = getPerfCacheRegistry();

export function clearReportExportCountsCache(): void {
  exportCountsCache.clear();
}

function unwrapOk(res: Result<string> | null): string | null {
  return res && res.ok ? res.value : null;
}

function safeCsvCount(fn: () => string): { count: number; available: boolean } {
  try {
    return { count: countCsvDataRows(fn()), available: true };
  } catch {
    return { count: 0, available: false };
  }
}

function resolveFastOrFallbackCounts(
  deps: ReportingUseCaseDeps,
  projectId: string,
  projectName: string,
  pvId: string | null,
  lockedIds: ReadonlySet<string>,
  snapshot?: ReportingExportSnapshot
) {
  if (deps.reporting.getFastExportCountsData) {
    return deps.reporting.getFastExportCountsData(projectId, pvId ?? undefined, lockedIds, snapshot);
  }
  const flowInput = deps.reporting.getPrismaFlowData(projectId, pvId ?? undefined, lockedIds);
  const metrics = computePrisma2020Flow({ ...flowInput, projectName });
  const searchImportRes = exportSearchAndImportLog(deps, projectId);
  const dedupRes = exportDeduplicationLog(deps, projectId);
  const screeningLongRes = exportScreeningLong(deps, projectId, pvId ?? undefined);
  const quotesRes = exportEvidenceQuotes(deps, projectId, pvId ?? undefined);
  const rmnRes = exportRmnSynthesis(deps, projectId);
  const incRes = exportIncludedStudies(deps, projectId, pvId ?? undefined);
  const ftExclRes = exportFulltextExclusions(deps, projectId, pvId ?? undefined);
  const retLogRes = exportRetrievalLog(deps, projectId, pvId ?? undefined);
  return {
    searchAndImportLog: searchImportRes.ok ? countCsvDataRows(searchImportRes.value.csv) : 0,
    deduplicationLog: dedupRes.ok ? countCsvDataRows(dedupRes.value.csv) : 0,
    screeningLong: screeningLongRes.ok ? countCsvDataRows(screeningLongRes.value.csv) : 0,
    evidenceQuotes: quotesRes.ok ? countCsvDataRows(quotesRes.value.csv) : 0,
    methodsLogEntries: deps.reporting.getMethodsLogData(projectId).length,
    includedStudies: incRes.ok ? countCsvDataRows(incRes.value.csv) : 0,
    primaryStudiesIncluded: metrics.totalStudiesIncluded,
    fulltextExclusions: ftExclRes.ok ? countCsvDataRows(ftExclRes.value.csv) : 0,
    retrievalLog: retLogRes.ok ? countCsvDataRows(retLogRes.value.csv) : 0,
    rmnTable: rmnRes.ok ? countCsvDataRows(rmnRes.value.csv) : 0,
  };
}

export interface ReportExportCountsPreloaded {
  readonly snapshot?: ReportingExportSnapshot;
  readonly dataset?: LoadedCodingDataset;
  readonly validationWorkbench?: ValidationWorkbenchDto;
  readonly decisionsMarkdown?: string | null;
  readonly codingExports?: {
    readonly long: string;
    readonly wide: string;
    readonly supplement: string;
    readonly codingAgreementDetail: string;
    readonly independentCoreDetail: string;
    readonly independentCoreSummary: string;
  };
}

export function getReportExportCounts(
  deps: ReportingUseCaseDeps,
  projectId: string,
  protocolVersionId?: string,
  preloaded?: ReportExportCountsPreloaded
): Result<ReportExportCountsDto> {
  const project = deps.projects.findById(projectId);
  if (!project) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);

  const allProtocols = deps.protocols.listByProject(projectId);
  const activeProtocol = selectActiveProtocolVersion(allProtocols, protocolVersionId);
  const pvId = activeProtocol?.id ?? null;

  const marker = deps.reporting.getExportCountsCacheMarker?.(projectId) ?? null;
  const cacheKey = marker
    ? `${projectId}::${pvId ?? 'default'}::${marker}::${activeProtocol?.contentSha256 ?? 'none'}`
    : null;
  if (cacheKey) {
    const cached = exportCountsCache.get(cacheKey);
    if (cached) return ok(cached);
  }

  const lockedIds = preloaded?.dataset?.blindLockState.lockedRecordIds ?? resolveStage4BlindLockState(deps as BlindLockDeps, projectId).lockedRecordIds;
  const sharedSnapshot = preloaded?.snapshot ?? getOrCreateSharedSnapshot(deps, projectId, pvId ?? undefined, { skipQuoteChecks: true });
  const fast = resolveFastOrFallbackCounts(deps, projectId, project.name, pvId, lockedIds, sharedSnapshot);

  const scrDeps = deps as unknown as ScreeningUseCaseDeps;
  const s1Source = pvId ? resolveStageSourceVersion(deps.protocols, projectId, pvId, 'STAGE_1').sourceVersionId : '';
  const s2Source = pvId ? resolveStageSourceVersion(deps.protocols, projectId, pvId, 'STAGE_2').sourceVersionId : '';
  const s3Source = pvId ? resolveStageSourceVersion(deps.protocols, projectId, pvId, 'STAGE_3').sourceVersionId : '';
  const stage1Count =
    pvId && scrDeps.screening?.countStageDecisionsExport
      ? scrDeps.screening.countStageDecisionsExport(projectId, 'STAGE_1', pvId, {
          filter: 'ALL_SCREENED', s1SourcePvId: s1Source, s2SourcePvId: s2Source, s3SourcePvId: s3Source,
        })
      : 0;
  const stage2Count =
    pvId && scrDeps.screening?.countStageDecisionsExport
      ? scrDeps.screening.countStageDecisionsExport(projectId, 'STAGE_2', pvId, {
          filter: 'ALL_SCREENED', s1SourcePvId: s1Source, s2SourcePvId: s2Source, s3SourcePvId: s3Source,
        })
      : 0;
  const qaCount =
    pvId && scrDeps.screening?.countStageDecisionsExport
      ? scrDeps.screening.countStageDecisionsExport(projectId, 'STAGE_3', pvId, {
          filter: 'ALL_SCREENED', s1SourcePvId: s1Source, s2SourcePvId: s2Source, s3SourcePvId: s3Source,
        })
      : 0;

  const codingDeps = deps as unknown as CodingAmendmentDepsWithLock;
  let codingWide = { count: 0, available: false };
  let codingLong = { count: 0, available: false };
  let evSupp = { count: 0, available: false };
  if (preloaded?.codingExports) {
    codingWide = safeCsvCount(() => preloaded.codingExports!.wide);
    codingLong = safeCsvCount(() => preloaded.codingExports!.long);
    evSupp = safeCsvCount(() => preloaded.codingExports!.supplement);
  } else if (codingDeps.coding) {
    try {
      const codingDataset = preloaded?.dataset ?? loadCodingOfRecordDataset(codingDeps, projectId, pvId ?? undefined);
      codingWide = safeCsvCount(() => generateCodingWideCsv(codingDataset.exportRecords, codingDataset.codebook));
      codingLong = safeCsvCount(() => generateCodingLongCsv(codingDataset.exportRecords, codingDataset.codebook));
      evSupp = safeCsvCount(() => generateEvidenceSupplementCsv(codingDataset.exportRecords));
    } catch {
      /* leave counts unavailable */
    }
  }

  const valRes = exportValidationResults(deps, projectId, preloaded?.validationWorkbench);
  const ccDeps = deps as unknown as CodingCheckExportDeps;
  const pilotCsv = preloaded?.codingExports ? preloaded.codingExports.codingAgreementDetail : (ccDeps.validation && ccDeps.coding ? unwrapOk(exportStage4PilotAgreementCsv(ccDeps, projectId, 'detail')) : null);
  const valDeps = deps as unknown as ValidationUseCaseDeps;
  const d38DetailCsv = preloaded?.codingExports ? preloaded.codingExports.independentCoreDetail : (valDeps.validation ? unwrapOk(exportIndependentCoreAgreementCsv(valDeps, projectId, 'detail')) : null);
  const d38SummaryCsv = preloaded?.codingExports ? preloaded.codingExports.independentCoreSummary : (valDeps.validation ? unwrapOk(exportIndependentCoreAgreementCsv(valDeps, projectId, 'summary')) : null);
  const supersededD38Samples = valDeps.validation
    ? valDeps.validation
        .listSamples(projectId)
        .filter((s) => s.sampleType === 'STAGE4_INDEPENDENT_CORE' && Boolean(s.supersededAt))
        .map((s) => ({ id: s.id, seed: s.seed, supersededByDecision: s.supersededByDecision ?? null }))
    : [];

  const decRes = preloaded?.decisionsMarkdown !== undefined ? null : exportDecisionsLog(deps, projectId);
  const decisionsMd = preloaded?.decisionsMarkdown !== undefined ? preloaded.decisionsMarkdown : (decRes && decRes.ok ? decRes.value.markdown : null);
  const decisionsRangeMatch = decisionsMd ? decisionsMd.match(/\((D\d+[^)]+)\)/) : null;
  const protocolFileCount = activeProtocol ? buildProtocolFilesPackage(activeProtocol).length : 0;
  const companionCount = Math.max(0, fast.includedStudies - fast.primaryStudiesIncluded);

  const dto: ReportExportCountsDto = {
    protocolVersionId: pvId,
    supersededD38Samples,
    items: {
      search_and_import_log: { count: fast.searchAndImportLog, unit: 'rows', available: true },
      deduplication_log: { count: fast.deduplicationLog, unit: 'rows', available: true },
      stage1_decisions: { count: stage1Count, unit: 'rows', available: Boolean(pvId) },
      stage2_decisions: { count: stage2Count, unit: 'rows', available: Boolean(pvId) },
      stage3_decisions: { count: qaCount, unit: 'rows', available: Boolean(pvId) },
      screening_decisions: { count: fast.screeningLong, unit: 'rows', available: true },
      evidence_quotes: { count: fast.evidenceQuotes, unit: 'rows', available: true },
      quality_appraisal: { count: qaCount, unit: 'rows', available: Boolean(pvId) },
      coding: { count: codingWide.count, unit: 'rows', available: codingWide.available },
      coding_long: { count: codingLong.count, unit: 'rows', available: codingLong.available },
      evidence_supplement: { count: evSupp.count, unit: 'rows', available: evSupp.available },
      rmn_table: { count: fast.rmnTable, unit: 'rows', available: true },
      validation_results: { count: valRes.ok ? countCsvDataRows(valRes.value.csv) : 0, unit: 'rows', available: valRes.ok },
      included_studies: { count: fast.includedStudies, unit: 'reports', available: true },
      zotero_zip: {
        count: fast.includedStudies,
        unit: 'reports',
        secondaryLabel:
          companionCount > 0
            ? `${fast.primaryStudiesIncluded} primary, ${companionCount} companion`
            : `${fast.primaryStudiesIncluded} primary`,
        available: true,
      },
      fulltext_exclusions: { count: fast.fulltextExclusions, unit: 'rows', available: true },
      retrieval_log: { count: fast.retrievalLog, unit: 'rows', available: true },
      coding_agreement: { count: pilotCsv ? countCsvDataRows(pilotCsv) : 0, unit: 'rows', available: Boolean(pilotCsv) },
      independent_core_agreement: { count: d38DetailCsv ? countCsvDataRows(d38DetailCsv) : 0, unit: 'rows', available: Boolean(d38DetailCsv) },
      independent_core_summary: { count: d38SummaryCsv ? countCsvDataRows(d38SummaryCsv) : 0, unit: 'rows', available: Boolean(d38SummaryCsv) },
      prisma_counts_csv: { count: PRISMA_COUNTS_CSV_ROW_COUNT, unit: 'rows', available: true },
      prisma_counts_json: { count: 1, unit: 'file', available: true },
      prisma_checklist_md: { count: 1, unit: 'file', available: true },
      prisma_checklist_csv: { count: 29, unit: 'rows', available: true },
      table1_markdown: { count: fast.primaryStudiesIncluded, unit: 'primary studies', available: true },
      table1_csv: { count: fast.primaryStudiesIncluded, unit: 'rows', available: true },
      included_studies_ris: { count: fast.primaryStudiesIncluded, unit: 'primary studies', available: true },
      included_studies_csl_json: { count: fast.primaryStudiesIncluded, unit: 'primary studies', available: true },
      citation_cff: { count: 1, unit: 'file', available: true },
      fair_datapackage: { count: 1, unit: 'file', available: true },
      prisma_flow: { count: 1, unit: 'file', available: true },
      prisma_flow_pdf: { count: 1, unit: 'file', available: true },
      methods_log: { count: 1, unit: 'file', secondaryLabel: `${fast.methodsLogEntries} run logs`, available: true },
      decisions_log: { count: 1, unit: 'file', secondaryLabel: decisionsRangeMatch?.[1], available: decisionsMd !== null },
      protocol_files: { count: protocolFileCount, unit: 'files', available: protocolFileCount > 0 },
      verification_pack: {
        count: fast.primaryStudiesIncluded,
        unit: 'primary studies',
        secondaryLabel: '5 files (companion reports are listed in the included studies export)',
        available: true,
      },
      review_explorer: {
        count: 1,
        unit: 'file',
        secondaryLabel: '7 screens · offline HTML',
        available: true,
      },
    },
  };

  if (cacheKey) {
    if (exportCountsCache.size >= EXPORT_COUNTS_CACHE_LIMIT) {
      const oldest = exportCountsCache.keys().next().value;
      if (oldest) exportCountsCache.delete(oldest);
    }
    exportCountsCache.set(cacheKey, dto);
  }
  return ok(dto);
}
