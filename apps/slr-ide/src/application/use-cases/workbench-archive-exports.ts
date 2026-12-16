import type { ReportingExportSnapshot } from '@/application/ports/reporting-ports';
import {
  generateCodingLongCsv,
  generateCodingWideCsv,
  generateEvidenceSupplementCsv,
} from '@/domain/coding/exports';
import {
  generatePrismaCountsCsv,
  generatePrismaCountsJson,
} from '@/domain/reporting/additional-exports';
import type { Prisma2020FlowMetrics } from '@/domain/reporting/types';
import { exportStage4PilotAgreementCsv, type CodingCheckExportDeps } from './coding-check-export-use-case';
import type { LoadedCodingDataset } from './coding-record-dataset';
import { exportIndependentCoreAgreementCsv } from './independent-core-export-use-case';
import {
  exportDecisionsLog,
  exportFulltextExclusions,
  exportIncludedStudies,
  exportProtocolFiles,
  exportRetrievalLog,
} from './reporting-additional-exports-use-cases';
import {
  exportDeduplicationLog,
  exportEvidenceQuotes,
  exportMethodsLog,
  exportRmnSynthesis,
  exportScreeningLong,
  exportSearchAndImportLog,
  exportValidationResults,
  type ReportingUseCaseDeps,
} from './reporting-use-cases';
import type { ValidationUseCaseDeps, ValidationWorkbenchDto } from './validation-dto';

function stripCostFields(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripCostFields);
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k === 'costUsd' || k === 'totalCost' || k === 'cost_usd' || k === 'total_cost') continue;
      out[k] = stripCostFields(v);
    }
    return out;
  }
  return value;
}

export function buildArchiveReportExports(params: {
  readonly deps: ReportingUseCaseDeps;
  readonly projectId: string;
  readonly protocolVersionId?: string;
  readonly metrics: Prisma2020FlowMetrics;
  readonly svg: string;
  readonly snapshot?: ReportingExportSnapshot;
  readonly validationWorkbench?: ValidationWorkbenchDto;
}): Readonly<Record<string, string>> {
  const { deps, projectId, protocolVersionId: pvId, metrics, svg, snapshot, validationWorkbench } = params;
  const inc = exportIncludedStudies(deps, projectId, pvId, snapshot);
  const ftx = exportFulltextExclusions(deps, projectId, pvId, snapshot);
  const scr = exportScreeningLong(deps, projectId, pvId, snapshot);
  const rmn = exportRmnSynthesis(deps, projectId, pvId, snapshot);
  const sLog = exportSearchAndImportLog(deps, projectId, snapshot);
  const dLog = exportDeduplicationLog(deps, projectId);
  const rLog = exportRetrievalLog(deps, projectId, pvId, snapshot);
  const quotes = exportEvidenceQuotes(deps, projectId, pvId);
  const decs = exportDecisionsLog(deps, projectId);
  const protoFiles = exportProtocolFiles(deps, projectId, pvId);
  const methodsRes = exportMethodsLog(deps, projectId, { snapshot, metrics });
  const sanitizedMethodsJson = methodsRes.ok
    ? JSON.stringify(stripCostFields(JSON.parse(methodsRes.value.json)), null, 2)
    : '';
  const valRes = exportValidationResults(
    deps as unknown as ReportingUseCaseDeps & ValidationUseCaseDeps,
    projectId,
    validationWorkbench
  );
  const prismaCountsCsv = generatePrismaCountsCsv(metrics);

  const exportsMap: Record<string, string> = {
    prisma_svg: svg,
    prisma_counts: prismaCountsCsv,
    prisma_counts_csv: prismaCountsCsv,
    prisma_counts_json: generatePrismaCountsJson(metrics),
    included_studies: inc.ok ? inc.value.csv : '',
    fulltext_exclusions: ftx.ok ? ftx.value.csv : '',
    screening_long: scr.ok ? scr.value.csv : '',
    rmn_synthesis: rmn.ok ? rmn.value.csv : '',
    search_and_import_log: sLog.ok ? sLog.value.csv : '',
    deduplication_log: dLog.ok ? dLog.value.csv : '',
    retrieval_log: rLog.ok ? rLog.value.csv : '',
    evidence_quotes: quotes.ok ? quotes.value.csv : '',
    decisions_log: decs.ok ? decs.value.markdown : '',
    protocol_files: protoFiles.ok ? protoFiles.value.json : '',
    methods_log: sanitizedMethodsJson,
    validation_results: valRes.ok ? valRes.value.csv : '',
  };
  return exportsMap;
}

export function buildArchiveCodingExports(params: {
  readonly deps: ValidationUseCaseDeps & Partial<CodingCheckExportDeps>;
  readonly projectId: string;
  readonly dataset: LoadedCodingDataset;
}): {
  readonly long: string;
  readonly wide: string;
  readonly supplement: string;
  readonly agreement: string;
  readonly codingAgreementDetail: string;
  readonly codingAgreementSummary: string;
  readonly independentCoreDetail: string;
  readonly independentCoreSummary: string;
} {
  const { deps, projectId, dataset } = params;
  const exportRecs = [...dataset.exportRecords];
  const cb = dataset.codebook;
  const canCheck = Boolean(deps.coding && deps.protocols && deps.validation);
  const detailRes = canCheck ? exportStage4PilotAgreementCsv(deps as CodingCheckExportDeps, projectId, 'detail') : null;
  const summaryRes = canCheck ? exportStage4PilotAgreementCsv(deps as CodingCheckExportDeps, projectId, 'summary') : null;
  const indDetailRes = deps.coding ? exportIndependentCoreAgreementCsv(deps, projectId, 'detail') : null;
  const indSummaryRes = deps.coding ? exportIndependentCoreAgreementCsv(deps, projectId, 'summary') : null;

  return {
    long: generateCodingLongCsv(exportRecs, cb),
    wide: generateCodingWideCsv(exportRecs, cb),
    supplement: generateEvidenceSupplementCsv(exportRecs),
    agreement: detailRes?.ok ? detailRes.value : '',
    codingAgreementDetail: detailRes?.ok ? detailRes.value : '',
    codingAgreementSummary: summaryRes?.ok ? summaryRes.value : '',
    independentCoreDetail: indDetailRes?.ok ? indDetailRes.value : '',
    independentCoreSummary: indSummaryRes?.ok ? indSummaryRes.value : '',
  };
}
