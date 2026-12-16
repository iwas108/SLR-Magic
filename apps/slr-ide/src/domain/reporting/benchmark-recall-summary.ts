import { computeWilsonCi95 } from '../validation/agreement-intervals';
import type {
  BenchmarkRecallReport,
  CitationChasingBenchmarkRecoveryItem,
  ConfidenceInterval95,
} from '../validation/types';

export interface BenchmarkRecallComputedSummary {
  readonly dbTotal: number;
  readonly dbRecalled: number;
  readonly dbMissed: number;
  readonly dbRate: number;
  readonly dbCi: ConfidenceInterval95;
  readonly studies: readonly CitationChasingBenchmarkRecoveryItem[];
  readonly nonDbTarget: number;
  readonly ccFound: number;
  readonly ccFoundByChasing: number;
  readonly ccStage1Inc: number;
  readonly ccCi: ConfidenceInterval95 | null;
  readonly fullSetSize: number;
  readonly totalRecalled: number;
  readonly totalRate: number;
  readonly totalCi: ConfidenceInterval95 | null;
}

/**
 * Computes the unified 46-study benchmark recall breakdown shared between
 * `validation_results.csv`, `GET /reports/summary`, and `ValidationSummaryPanel`.
 */
export function computeBenchmarkRecallSummary(
  bm: BenchmarkRecallReport | null | undefined
): BenchmarkRecallComputedSummary | null {
  if (!bm) return null;
  const hasAny =
    bm.totalBenchmarks > 0 || (bm.citationChasingRecoveryByStudy?.some((s) => s.found) ?? false);
  if (!hasAny) return null;

  const dbTotal = bm.databaseBenchmarksCount ?? bm.totalBenchmarks;
  const dbRecalled =
    bm.databaseStage1Included ??
    (bm.databaseBenchmarksCount !== undefined
      ? Math.min(dbTotal, bm.stage1Included)
      : bm.stage1Included);
  const dbMissed = Math.max(0, dbTotal - dbRecalled);
  const dbRate = bm.databaseStage1Recall ?? (dbTotal > 0 ? dbRecalled / dbTotal : bm.stage1Recall);
  const dbCi = bm.databaseStage1RecallCi95 ?? bm.stage1RecallCi95;

  const studies = bm.citationChasingRecoveryByStudy ?? [];
  const ccCount = typeof bm.citationChasingRecoveredCount === 'number' ? bm.citationChasingRecoveredCount : 0;
  const nonDbTarget =
    bm.nonDatabaseBenchmarksTargetCount ??
    (studies.length > 0
      ? studies.length
      : Math.max(ccCount, Math.max(0, bm.totalBenchmarks - dbTotal)));
  const ccFound =
    studies.length > 0 ? studies.filter((s) => s.found).length : ccCount;
  const ccFoundByChasing =
    studies.length > 0
      ? studies.filter((s) => s.found && s.foundVia === 'CITATION_CHASING').length
      : ccFound;
  const ccStage1Inc =
    studies.length > 0
      ? studies.filter((s) => s.found && s.stage1Decision === 'INCLUDE').length
      : (bm.citationChasingStage1Included ?? Math.max(0, bm.stage1Included - dbRecalled));
  const ccCi = nonDbTarget > 0 ? computeWilsonCi95(ccFound, nonDbTarget) : null;

  const fullSetSize = dbTotal + nonDbTarget;
  const totalRecalled = Math.min(fullSetSize, dbRecalled + ccStage1Inc);
  const totalRate = fullSetSize > 0 ? totalRecalled / fullSetSize : 0;
  const totalCi = fullSetSize > 0 ? computeWilsonCi95(totalRecalled, fullSetSize) : null;

  return {
    dbTotal,
    dbRecalled,
    dbMissed,
    dbRate,
    dbCi,
    studies,
    nonDbTarget,
    ccFound,
    ccFoundByChasing,
    ccStage1Inc,
    ccCi,
    fullSetSize,
    totalRecalled,
    totalRate,
    totalCi,
  };
}
