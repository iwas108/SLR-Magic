import { stripPathToBasename } from './bundle-security';
import { resolveRmnDimensionCounts } from './prisma-stage-counts';
import type { Prisma2020FlowMetrics } from './types';

function escapeCsv(val: unknown): string {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function optCount(val: number | undefined): number {
  return typeof val === 'number' ? val : 0;
}

/**
 * Counts data rows in a generated RFC-4180 CSV string (excluding header row and blank trailing lines).
 * Handles embedded newlines and escaped quotes (`""`) inside quoted cells.
 */
export function countCsvDataRows(csv: string): number {
  const text = csv.replace(/^\uFEFF/, '');
  if (text.length === 0) return 0;

  let inQuotes = false;
  let recordCount = 0;
  let currentHasContent = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') i++;
        else inQuotes = false;
      }
      currentHasContent = true;
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
      currentHasContent = true;
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      if (currentHasContent) {
        recordCount++;
        currentHasContent = false;
      }
    } else {
      currentHasContent = true;
    }
  }

  if (currentHasContent) {
    recordCount++;
  }

  return recordCount > 1 ? recordCount - 1 : 0;
}

export interface IncludedStudyExportRow {
  readonly recordId: string;
  readonly shortId: string;
  readonly citationKey: string;
  readonly identificationArm: 'DATABASES' | 'OTHER_METHODS';
  readonly reportRole: 'PRIMARY' | 'COMPANION';
  readonly primaryStudyRecordId: string;
  readonly companionRecordIds: ReadonlyArray<string>;
  readonly title: string;
  readonly authors: string | null;
  readonly year: number | null;
  readonly venue: string | null;
  readonly doi: string | null;
  readonly qaTotal: number | null;
  readonly qaBand: string | null;
  readonly stage4Coded: 'YES' | 'NO' | 'BLIND_LOCKED' | 'COMPANION_OF_PRIMARY';
}

export function generateIncludedStudiesCsv(
  rows: ReadonlyArray<IncludedStudyExportRow>
): string {
  const headers = [
    'Record_ID', 'Short_ID', 'Citation_Key', 'Identification_Arm',
    'Report_Role', 'Primary_Study_Record_ID', 'Companion_Record_IDs',
    'Title', 'Authors', 'Year', 'Venue', 'DOI',
    'QA_Total', 'QA_Band', 'Stage4_Coded',
  ];
  const lines = rows.map((r) =>
    [
      escapeCsv(r.recordId),
      escapeCsv(r.shortId),
      escapeCsv(r.citationKey),
      escapeCsv(r.identificationArm),
      escapeCsv(r.reportRole),
      escapeCsv(r.primaryStudyRecordId),
      escapeCsv(r.companionRecordIds.join('; ')),
      escapeCsv(r.title),
      escapeCsv(r.authors),
      escapeCsv(r.year),
      escapeCsv(r.venue),
      escapeCsv(r.doi),
      escapeCsv(r.qaTotal),
      escapeCsv(r.qaBand),
      escapeCsv(r.stage4Coded),
    ].join(',')
  );
  return [headers.join(','), ...lines].join('\r\n');
}

export interface FulltextExclusionExportRow {
  readonly recordId: string;
  readonly shortId: string;
  readonly identificationArm: 'DATABASES' | 'OTHER_METHODS';
  readonly title: string;
  readonly authors: string | null;
  readonly year: number | null;
  readonly doi: string | null;
  readonly primaryReasonCode: string;
  readonly primaryReasonLabel: string;
  readonly allViolatedCodes: ReadonlyArray<string>;
  readonly effectiveSource: 'HUMAN' | 'AI' | 'UNSCREENED';
  readonly humanRationale: string;
}

export function generateFulltextExclusionsCsv(
  rows: ReadonlyArray<FulltextExclusionExportRow>
): string {
  const headers = [
    'Record_ID', 'Short_ID', 'Identification_Arm', 'Title', 'Authors', 'Year', 'DOI',
    'Primary_Reason_Code', 'Primary_Reason_Label', 'All_Violated_Codes',
    'Effective_Source', 'Human_Rationale',
  ];
  const lines = rows.map((r) =>
    [
      escapeCsv(r.recordId),
      escapeCsv(r.shortId),
      escapeCsv(r.identificationArm),
      escapeCsv(r.title),
      escapeCsv(r.authors ?? ''),
      escapeCsv(r.year ?? ''),
      escapeCsv(r.doi ?? ''),
      escapeCsv(r.primaryReasonCode),
      escapeCsv(r.primaryReasonLabel),
      escapeCsv(r.allViolatedCodes.join('; ')),
      escapeCsv(r.effectiveSource),
      escapeCsv(r.humanRationale),
    ].join(',')
  );
  return [headers.join(','), ...lines].join('\r\n');
}

export interface RetrievalLogExportRow {
  readonly recordId: string;
  readonly shortId: string;
  readonly identificationArm: 'DATABASES' | 'OTHER_METHODS';
  readonly title: string;
  readonly year: number | null;
  readonly doi: string | null;
  readonly retrievalStatus: string;
  readonly notRetrievedReason: string;
  readonly source: string;
  readonly fileName: string;
  readonly fileSha256: string;
  readonly lastEventAt: string;
}

export function generateRetrievalLogCsv(
  rows: ReadonlyArray<RetrievalLogExportRow>
): string {
  const headers = [
    'Record_ID', 'Short_ID', 'Identification_Arm', 'Title', 'Year', 'DOI',
    'Retrieval_Status', 'Not_Retrieved_Reason', 'Source', 'File_Name', 'File_SHA256', 'Last_Event_At',
  ];
  const lines = rows.map((r) =>
    [
      escapeCsv(r.recordId),
      escapeCsv(r.shortId),
      escapeCsv(r.identificationArm),
      escapeCsv(r.title),
      escapeCsv(r.year ?? ''),
      escapeCsv(r.doi ?? ''),
      escapeCsv(r.retrievalStatus),
      escapeCsv(r.notRetrievedReason),
      escapeCsv(r.source),
      escapeCsv(stripPathToBasename(r.fileName)),
      escapeCsv(r.fileSha256),
      escapeCsv(r.lastEventAt),
    ].join(',')
  );
  return [headers.join(','), ...lines].join('\r\n');
}

export const PRISMA_COUNTS_CSV_ROW_COUNT = 43;

export function generatePrismaCountsCsv(m: Prisma2020FlowMetrics): string {
  const headers = ['Section', 'Arm', 'Metric', 'Count', 'Notes'];
  const rmn = resolveRmnDimensionCounts(m.rmnDimensionCounts, m.rmnLatencyCounts);
  const rows: Array<[string, string, string, number, string]> = [
    ['Identification', 'Databases', 'Databases searched', m.databasesSearchedCount, ''],
    ['Identification', 'Databases', 'Records identified (hits reported)', m.databaseTotalIdentified ?? m.databaseRecordsIdentified, ''],
    ['Identification', 'Databases', 'Automation removed', optCount(m.databaseAutomationRemoved), ''],
    ['Identification', 'Databases', 'Removed for other reasons', optCount(m.databaseOtherRemoved), ''],
    ['Identification', 'Databases', 'Records after automation and document-type removal', m.databaseRecordsAfterPreRemoval ?? m.databaseRecordsIdentified, ''],
    ['Identification', 'Databases', 'Duplicates removed', m.databaseDuplicatesRemoved, ''],
    ['Identification', 'Databases', 'Records screened', m.databaseRecordsScreened, ''],
    ['Identification', 'Other methods', 'Records identified', m.otherMethodsRecordsIdentified, ''],
    ['Identification', 'Other methods', 'Removed before screening', optCount(m.otherMethodsAutomationRemoved), m.otherMethodsAutomationReason ?? ''],
    ['Identification', 'Other methods', 'Removed for other reasons', optCount(m.otherMethodsOtherRemoved), ''],
    ['Identification', 'Other methods', 'Duplicates removed', m.otherMethodsDuplicatesRemoved, ''],
    ['Identification', 'Other methods', 'Unique records screened', optCount(m.otherMethodsUniqueRecords), ''],
    ['Stage 1', 'Databases', 'Screened', m.stage1Screened, ''],
    ['Stage 1', 'Databases', 'Included', m.stage1Included ?? m.fulltextReportsSought, ''],
    ['Stage 1', 'Databases', 'Excluded', m.stage1Excluded, ''],
    ['Stage 1', 'Other methods', 'Screened', m.otherStage1Screened ?? (m.otherMethodsReportsSought + m.otherStage1Excluded), ''],
    ['Stage 1', 'Other methods', 'Included', m.otherStage1Included ?? m.otherMethodsReportsSought, ''],
    ['Stage 1', 'Other methods', 'Excluded', m.otherStage1Excluded, ''],
    ['Retrieval', 'Databases', 'Reports sought', m.fulltextReportsSought, ''],
    ['Retrieval', 'Databases', 'Reports not retrieved', m.fulltextReportsNotRetrieved, ''],
    ['Retrieval', 'Databases', 'Reports assessed', m.fulltextReportsAssessed, ''],
    ['Retrieval', 'Other methods', 'Reports sought', m.otherMethodsReportsSought, ''],
    ['Retrieval', 'Other methods', 'Reports not retrieved', m.otherMethodsReportsNotRetrieved, ''],
    ['Retrieval', 'Other methods', 'Reports assessed', m.otherMethodsReportsAssessed, ''],
    ['Stage 2', 'Databases', 'Reports excluded', m.fulltextReportsExcluded, ''],
    ['Stage 2', 'Other methods', 'Reports excluded', m.otherMethodsReportsExcluded, ''],
    ['Inclusion', 'Databases', 'Studies included', m.databaseStudiesIncluded ?? Math.max(0, m.totalStudiesIncluded - m.otherMethodsStudiesIncluded), ''],
    ['Inclusion', 'Databases', 'Reports of included studies', m.databaseReportsOfIncludedStudies ?? Math.max(0, m.totalReportsOfIncludedStudies - (m.otherMethodsReportsOfIncludedStudies ?? m.otherMethodsStudiesIncluded)), ''],
    ['Inclusion', 'Other methods', 'Studies included', m.otherMethodsStudiesIncluded, ''],
    ['Inclusion', 'Other methods', 'Reports of included studies', m.otherMethodsReportsOfIncludedStudies ?? m.otherMethodsStudiesIncluded, ''],
    ['Inclusion', 'Combined', 'Studies included in review', m.totalStudiesIncluded, ''],
    ['Inclusion', 'Combined', 'Reports of included studies', m.totalReportsOfIncludedStudies, ''],
    ['Stage 3 QA', 'Combined', 'High quality (>= 6.0)', m.qaBandCounts.high, 'D3: QA does not exclude'],
    ['Stage 3 QA', 'Combined', 'Moderate quality (4.0-5.5)', m.qaBandCounts.moderate, ''],
    ['Stage 3 QA', 'Combined', 'Low quality (< 4.0)', m.qaBandCounts.low, ''],
    ['Stage 4', 'Combined', 'Studies coded', m.studiesCodedInStage4, ''],
    ['Stage 4 R/M/N', 'Latency', 'Reported (R) / Mentioned (M) / Not reported (N)', rmn.LATENCY.R, `M=${rmn.LATENCY.M}, N=${rmn.LATENCY.N}`],
    ['Stage 4 R/M/N', 'Memory', 'Reported (R) / Mentioned (M) / Not reported (N)', rmn.MEMORY.R, `M=${rmn.MEMORY.M}, N=${rmn.MEMORY.N}`],
    ['Stage 4 R/M/N', 'Energy', 'Reported (R) / Mentioned (M) / Not reported (N)', rmn.ENERGY.R, `M=${rmn.ENERGY.M}, N=${rmn.ENERGY.N}`],
    ['Stage 4 R/M/N', 'Thermal', 'Reported (R) / Mentioned (M) / Not reported (N)', rmn.THERMAL.R, `M=${rmn.THERMAL.M}, N=${rmn.THERMAL.N}`],
    ['Stage 4 R/M/N', 'Network', 'Reported (R) / Mentioned (M) / Not reported (N)', rmn.NETWORK.R, `M=${rmn.NETWORK.M}, N=${rmn.NETWORK.N}`],
    ['Stage 4 R/M/N', 'Compute utilisation', 'Reported (R) / Mentioned (M) / Not reported (N)', rmn.COMPUTE_UTIL.R, `M=${rmn.COMPUTE_UTIL.M}, N=${rmn.COMPUTE_UTIL.N}`],
    ['Reconciliation', 'All', 'Consistent (1=yes, 0=no)', m.reconciliation.isConsistent ? 1 : 0, m.reconciliation.status],
  ];
  const lines = rows.map((r) => r.map(escapeCsv).join(','));
  return [headers.join(','), ...lines].join('\r\n');
}

export function generatePrismaCountsJson(m: Prisma2020FlowMetrics): string {
  return JSON.stringify(
    {
      projectName: m.projectName ?? null,
      searchDateSummary: m.searchDateSummary ?? null,
      stageSources: m.stageSources ?? null,
      identification: {
        databasesSearchedCount: m.databasesSearchedCount,
        databaseTotalIdentified: m.databaseTotalIdentified ?? m.databaseRecordsIdentified,
        databaseAutomationRemoved: optCount(m.databaseAutomationRemoved),
        databaseOtherRemoved: optCount(m.databaseOtherRemoved),
        databaseRecordsAfterPreRemoval: m.databaseRecordsAfterPreRemoval ?? m.databaseRecordsIdentified,
        databaseDuplicatesRemoved: m.databaseDuplicatesRemoved,
        databaseRecordsScreened: m.databaseRecordsScreened,
        otherMethodsRecordsIdentified: m.otherMethodsRecordsIdentified,
        otherMethodsAutomationRemoved: optCount(m.otherMethodsAutomationRemoved),
        otherMethodsOtherRemoved: optCount(m.otherMethodsOtherRemoved),
        otherMethodsDuplicatesRemoved: m.otherMethodsDuplicatesRemoved,
        otherMethodsUniqueRecords: optCount(m.otherMethodsUniqueRecords),
      },
      stage1: {
        databases: { screened: m.stage1Screened, included: m.stage1Included ?? m.fulltextReportsSought, excluded: m.stage1Excluded, modelOnly: optCount(m.stage1ModelOnly), humanReviewed: optCount(m.stage1HumanReviewed), humanOverridden: optCount(m.stage1HumanOverridden), reasons: m.stage1ExclusionReasons },
        otherMethods: { screened: m.otherStage1Screened ?? (m.otherMethodsReportsSought + m.otherStage1Excluded), included: m.otherStage1Included ?? m.otherMethodsReportsSought, excluded: m.otherStage1Excluded, modelOnly: optCount(m.otherStage1ModelOnly), humanReviewed: optCount(m.otherStage1HumanReviewed), humanOverridden: optCount(m.otherStage1HumanOverridden), reasons: m.otherStage1ExclusionReasons },
      },
      retrieval: {
        databases: { sought: m.fulltextReportsSought, notRetrieved: m.fulltextReportsNotRetrieved, assessed: m.fulltextReportsAssessed, notRetrievedReasons: m.fulltextNotRetrievedReasons },
        otherMethods: { sought: m.otherMethodsReportsSought, notRetrieved: m.otherMethodsReportsNotRetrieved, assessed: m.otherMethodsReportsAssessed, notRetrievedReasons: m.otherMethodsNotRetrievedReasons ?? [] },
      },
      stage2: {
        databases: { assessed: m.fulltextReportsAssessed, excluded: m.fulltextReportsExcluded, modelOnly: optCount(m.stage2ModelOnly), humanReviewed: optCount(m.stage2HumanReviewed), humanOverridden: optCount(m.stage2HumanOverridden), primaryReasons: m.stage2ExclusionReasons, anyCodeReasons: m.stage2AnyCodeExclusionReasons ?? [] },
        otherMethods: { assessed: m.otherMethodsReportsAssessed, excluded: m.otherMethodsReportsExcluded, modelOnly: optCount(m.otherStage2ModelOnly), humanReviewed: optCount(m.otherStage2HumanReviewed), humanOverridden: optCount(m.otherStage2HumanOverridden), primaryReasons: m.otherMethodsExclusionReasons ?? [], anyCodeReasons: m.otherMethodsStage2AnyCodeExclusionReasons ?? [] },
      },
      inclusion: {
        databaseStudiesIncluded: m.databaseStudiesIncluded ?? Math.max(0, m.totalStudiesIncluded - m.otherMethodsStudiesIncluded),
        databaseReportsOfIncludedStudies: m.databaseReportsOfIncludedStudies ?? Math.max(0, m.totalReportsOfIncludedStudies - (m.otherMethodsReportsOfIncludedStudies ?? m.otherMethodsStudiesIncluded)),
        otherMethodsStudiesIncluded: m.otherMethodsStudiesIncluded,
        otherMethodsReportsOfIncludedStudies: m.otherMethodsReportsOfIncludedStudies ?? m.otherMethodsStudiesIncluded,
        totalStudiesIncluded: m.totalStudiesIncluded,
        totalReportsOfIncludedStudies: m.totalReportsOfIncludedStudies,
      },
      qaBandCounts: m.qaBandCounts,
      studiesCodedInStage4: m.studiesCodedInStage4,
      rmnDimensionCounts: resolveRmnDimensionCounts(m.rmnDimensionCounts, m.rmnLatencyCounts),
      reconciliation: m.reconciliation,
    },
    null,
    2
  );
}
