import type { Prisma2020FlowMetrics } from './types';

export const PRISMA_STUDY_COUNTING_RULE =
  'Each included study is counted once in the identification arm of its primary study report; companion reports (D23) are counted as additional reports in their own identification arm, and combined studies equal database-arm studies plus other-methods studies.';

export interface IncludedStudiesReconciliationDiffs {
  readonly includedStudiesSumDiff: number;
  readonly databaseIncludedReportsDiff: number;
  readonly otherIncludedReportsDiff: number;
}

export interface PerArmIncludedSummary extends IncludedStudiesReconciliationDiffs {
  readonly databaseStudiesIncluded: number;
  readonly databaseReportsOfIncludedStudies: number;
  readonly databaseAdditionalReports: number;
  readonly otherMethodsStudiesIncluded: number;
  readonly otherMethodsReportsOfIncludedStudies: number;
  readonly otherMethodsAdditionalReports: number;
  readonly totalStudiesIncluded: number;
  readonly totalReportsOfIncludedStudies: number;
  readonly additionalReportsOfIncludedStudies: number;
  readonly includedTotalDiff: number;
}

function resolvePrimaryStudyId(
  recordId: string,
  studyGroupingMap?: ReadonlyMap<string, string>
): string {
  const mapped = studyGroupingMap?.get(recordId);
  return mapped && mapped !== recordId ? mapped : recordId;
}

function attributeArmReports(params: {
  readonly recordIds: ReadonlyArray<string>;
  readonly ownStudyIds: Set<string>;
  readonly dbIncludedSet: ReadonlySet<string>;
  readonly otherIncludedSet: ReadonlySet<string>;
  readonly dbStudyIds: Set<string>;
  readonly otherStudyIds: Set<string>;
  readonly studyGroupingMap?: ReadonlyMap<string, string>;
}): number {
  let additionalReports = 0;
  for (const recordId of params.recordIds) {
    const primaryId = resolvePrimaryStudyId(recordId, params.studyGroupingMap);
    if (primaryId !== recordId) {
      additionalReports++;
      if (params.dbIncludedSet.has(primaryId)) {
        params.dbStudyIds.add(primaryId);
      } else if (params.otherIncludedSet.has(primaryId)) {
        params.otherStudyIds.add(primaryId);
      }
    } else {
      params.ownStudyIds.add(recordId);
    }
  }
  return additionalReports;
}

/**
 * Computes PRISMA 2020 included studies reconciliation diffs:
 * (a) databaseStudiesIncluded + otherMethodsStudiesIncluded = totalStudiesIncluded
 * (b) reports - additionalReports = studies per arm (databases and other methods).
 */
export function computeIncludedStudiesReconciliation(counts: {
  readonly databaseStudiesIncluded: number;
  readonly databaseReportsOfIncludedStudies: number;
  readonly databaseAdditionalReports: number;
  readonly otherMethodsStudiesIncluded: number;
  readonly otherMethodsReportsOfIncludedStudies: number;
  readonly otherMethodsAdditionalReports: number;
  readonly totalStudiesIncluded: number;
}): IncludedStudiesReconciliationDiffs {
  return {
    includedStudiesSumDiff:
      counts.totalStudiesIncluded -
      (counts.databaseStudiesIncluded + counts.otherMethodsStudiesIncluded),
    databaseIncludedReportsDiff:
      counts.databaseReportsOfIncludedStudies -
      counts.databaseAdditionalReports -
      counts.databaseStudiesIncluded,
    otherIncludedReportsDiff:
      counts.otherMethodsReportsOfIncludedStudies -
      counts.otherMethodsAdditionalReports -
      counts.otherMethodsStudiesIncluded,
  };
}

/**
 * Separates included studies from included reports per identification arm under D23 study grouping.
 * Each study is counted once in its primary study report's identification arm, while companion
 * reports are counted as reports and additional reports in their own identification arm.
 */
export function computePerArmIncludedSummary(params: {
  readonly dbIncludedRecordIds: ReadonlyArray<string>;
  readonly otherIncludedRecordIds: ReadonlyArray<string>;
  readonly finalIncludedRecordIds: ReadonlySet<string>;
  readonly studyGroupingMap?: ReadonlyMap<string, string>;
}): PerArmIncludedSummary {
  const dbIncludedSet = new Set(params.dbIncludedRecordIds);
  const otherIncludedSet = new Set(params.otherIncludedRecordIds);
  const dbStudyIds = new Set<string>();
  const otherStudyIds = new Set<string>();

  const databaseAdditionalReports = attributeArmReports({
    recordIds: params.dbIncludedRecordIds,
    ownStudyIds: dbStudyIds,
    dbIncludedSet,
    otherIncludedSet,
    dbStudyIds,
    otherStudyIds,
    studyGroupingMap: params.studyGroupingMap,
  });
  const otherMethodsAdditionalReports = attributeArmReports({
    recordIds: params.otherIncludedRecordIds,
    ownStudyIds: otherStudyIds,
    dbIncludedSet,
    otherIncludedSet,
    dbStudyIds,
    otherStudyIds,
    studyGroupingMap: params.studyGroupingMap,
  });

  const databaseStudiesIncluded = dbStudyIds.size;
  const databaseReportsOfIncludedStudies = params.dbIncludedRecordIds.length;
  const otherMethodsStudiesIncluded = otherStudyIds.size;
  const otherMethodsReportsOfIncludedStudies = params.otherIncludedRecordIds.length;

  const expectedTotalReports =
    databaseReportsOfIncludedStudies + otherMethodsReportsOfIncludedStudies;
  const hasFinalIncluded = params.finalIncludedRecordIds.size > 0;
  const includedTotalDiff = hasFinalIncluded
    ? params.finalIncludedRecordIds.size - expectedTotalReports
    : 0;
  const totalReportsOfIncludedStudies = hasFinalIncluded
    ? params.finalIncludedRecordIds.size
    : expectedTotalReports;

  const effectiveIncludedIds = hasFinalIncluded
    ? Array.from(params.finalIncludedRecordIds)
    : [...params.dbIncludedRecordIds, ...params.otherIncludedRecordIds];
  const uniqueStudyIds = new Set(
    effectiveIncludedIds.map((id) => resolvePrimaryStudyId(id, params.studyGroupingMap))
  );
  const totalStudiesIncluded = uniqueStudyIds.size;
  const additionalReportsOfIncludedStudies = Math.max(
    0,
    totalReportsOfIncludedStudies - totalStudiesIncluded
  );

  const diffs = computeIncludedStudiesReconciliation({
    databaseStudiesIncluded,
    databaseReportsOfIncludedStudies,
    databaseAdditionalReports,
    otherMethodsStudiesIncluded,
    otherMethodsReportsOfIncludedStudies,
    otherMethodsAdditionalReports,
    totalStudiesIncluded,
  });

  return {
    databaseStudiesIncluded,
    databaseReportsOfIncludedStudies,
    databaseAdditionalReports,
    otherMethodsStudiesIncluded,
    otherMethodsReportsOfIncludedStudies,
    otherMethodsAdditionalReports,
    totalStudiesIncluded,
    totalReportsOfIncludedStudies,
    additionalReportsOfIncludedStudies,
    includedTotalDiff,
    ...diffs,
  };
}

/**
 * Formats Row 5 (Included per arm) and Row 6 (Total included) box lines.
 */
export function buildIncludedBoxLines(m: Prisma2020FlowMetrics): {
  dbIncLines: string[];
  otherIncLines: string[];
  incLines: string[];
} {
  const totalAdditional = m.additionalReportsOfIncludedStudies ?? 0; // invariant-ok: optional PRISMA field
  const incLines = [
    `Studies included in review: n = ${m.totalStudiesIncluded}`,
    `Reports of included studies: n = ${m.totalReportsOfIncludedStudies}`,
    ...(totalAdditional > 0
      ? [`• Additional report${totalAdditional > 1 ? 's' : ''} of included studies: n = ${totalAdditional}`]
      : []),
  ];

  const otherReports = m.otherMethodsReportsOfIncludedStudies ?? m.otherMethodsStudiesIncluded;
  const otherAdditional = m.otherMethodsAdditionalReports ?? 0; // invariant-ok: optional PRISMA field
  const otherIncLines = [
    `Studies included: n = ${m.otherMethodsStudiesIncluded}`,
    `Reports of included studies: n = ${otherReports}`,
    ...(otherAdditional > 0
      ? [`• Additional report${otherAdditional > 1 ? 's' : ''}: n = ${otherAdditional}`]
      : []),
  ];

  const dbStudies =
    m.databaseStudiesIncluded ??
    Math.max(0, m.totalStudiesIncluded - m.otherMethodsStudiesIncluded);
  const dbReports =
    m.databaseReportsOfIncludedStudies ??
    Math.max(0, m.totalReportsOfIncludedStudies - otherReports);
  const dbAdditional =
    m.databaseAdditionalReports ?? Math.max(0, dbReports - dbStudies);
  const dbIncLines = [
    `Studies included: n = ${dbStudies}`,
    `Reports of included studies: n = ${dbReports}`,
    ...(dbAdditional > 0
      ? [`• Additional report${dbAdditional > 1 ? 's' : ''}: n = ${dbAdditional}`]
      : []),
  ];

  return { dbIncLines, otherIncLines, incLines };
}
