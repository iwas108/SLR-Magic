import { sha256Hex } from '@/domain/shared/sha256';
import { generateMethodsLogJson } from './methods-log-generator';
import type { Prisma2020FlowMetrics, ReplicationManifest, ReplicationManifestCounts } from './types';

export { generateMethodsLogJson };

function escapeCsv(val: unknown): string {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export type ScreeningFinalStatusCode =
  | 'AWAITING_STAGE_1'
  | 'AWAITING_RETRIEVAL'
  | 'AWAITING_STAGE_2'
  | 'EXCLUDED_STAGE_1'
  | 'NOT_RETRIEVED'
  | 'EXCLUDED_STAGE_2'
  | 'INCLUDED';

export const SCREENING_FINAL_STATUS_LABELS: Record<ScreeningFinalStatusCode, string> = {
  AWAITING_STAGE_1: 'Awaiting (Stage 1 screening)',
  AWAITING_RETRIEVAL: 'Awaiting (Full text retrieval)',
  AWAITING_STAGE_2: 'Awaiting (Stage 2 assessment)',
  EXCLUDED_STAGE_1: 'Excluded (Stage 1)',
  NOT_RETRIEVED: 'Not retrieved',
  EXCLUDED_STAGE_2: 'Excluded (Stage 2)',
  INCLUDED: 'Included study',
};

export function deriveScreeningFinalStatus(params: {
  readonly stage1Decision: string | null;
  readonly retrievalStatus: string | null;
  readonly notRetrievedReason: string | null;
  readonly stage2Decision: string | null;
  readonly stage2NeedsHuman?: boolean;
}): { readonly code: ScreeningFinalStatusCode; readonly label: string } {
  let code: ScreeningFinalStatusCode;
  if (!params.stage1Decision || params.stage1Decision === 'NOT_ASSESSED') {
    code = 'AWAITING_STAGE_1';
  } else if (params.stage1Decision === 'EXCLUDE') {
    code = 'EXCLUDED_STAGE_1';
  } else if (params.retrievalStatus !== 'RETRIEVED') {
    if (params.retrievalStatus === 'NOT_RETRIEVED' && params.notRetrievedReason) {
      code = 'NOT_RETRIEVED';
    } else {
      code = 'AWAITING_RETRIEVAL';
    }
  } else if (
    !params.stage2Decision ||
    params.stage2Decision === 'NOT_ASSESSED' ||
    (params.stage2Decision === 'EXCLUDE' && Boolean(params.stage2NeedsHuman))
  ) {
    code = 'AWAITING_STAGE_2';
  } else if (params.stage2Decision === 'EXCLUDE') {
    code = 'EXCLUDED_STAGE_2';
  } else {
    code = 'INCLUDED';
  }
  return { code, label: SCREENING_FINAL_STATUS_LABELS[code] };
}

export interface ScreeningLongRow {
  readonly recordId: string;
  readonly identificationArm?: 'DATABASES' | 'OTHER_METHODS';
  readonly title: string;
  readonly authors: string | null;
  readonly year: number | null;
  readonly doi: string | null;
  readonly doiSource?: string | null;
  readonly stage1Decision: string | null;
  readonly stage1Reason: string | null;
  readonly stage1Quote: string | null;
  readonly stage2Decision: string | null;
  readonly stage2Reason: string | null;
  readonly stage3Decision: string | null;
  readonly stage3QaBand: string | null;
  readonly finalStatus: ScreeningFinalStatusCode;
  readonly finalStatusLabel: string;
  readonly outcomeStatus?: string | null;
  readonly technicalErrorCode?: string | null;
}

export function generateScreeningLongCsv(
  rows: ReadonlyArray<ScreeningLongRow>
): string {
  const header = [
    'Record_ID',
    'Identification_Arm',
    'Title',
    'Authors',
    'Year',
    'DOI',
    'DOI_Source',
    'Stage1_Decision',
    'Stage1_Reason',
    'Stage1_Quote',
    'Stage2_Decision',
    'Stage2_Reason',
    'Stage3_Decision',
    'Stage3_QA_Band',
    'Final_Status',
    'Final_Status_Label',
    'Outcome_Status',
    'Technical_Error_Code',
  ].join(',');

  const lines = rows.map((r) =>
    [
      escapeCsv(r.recordId),
      escapeCsv(r.identificationArm ?? 'DATABASES'),
      escapeCsv(r.title),
      escapeCsv(r.authors),
      escapeCsv(r.year),
      escapeCsv(r.doi),
      escapeCsv(r.doiSource ?? (r.doi ? 'IMPORTED' : '')),
      escapeCsv(r.stage1Decision),
      escapeCsv(r.stage1Reason),
      escapeCsv(r.stage1Quote),
      escapeCsv(r.stage2Decision),
      escapeCsv(r.stage2Reason),
      escapeCsv(r.stage3Decision),
      escapeCsv(r.stage3QaBand),
      escapeCsv(r.finalStatus),
      escapeCsv(r.finalStatusLabel),
      escapeCsv(r.outcomeStatus ?? ''),
      escapeCsv(r.technicalErrorCode ?? ''),
    ].join(',')
  );

  return [header, ...lines].join('\r\n');
}

export interface EvidenceQuoteRow {
  readonly recordId: string;
  readonly stage: string;
  readonly criterionOrField: string;
  readonly codeOrDecision: string;
  readonly quote: string;
  readonly pageNumber?: number | null;
}

export function generateEvidenceQuotesCsv(
  quotes: ReadonlyArray<EvidenceQuoteRow>
): string {
  const header = [
    'Record_ID',
    'Stage',
    'Criterion_Or_Field',
    'Code_Or_Decision',
    'Verbatim_Quote',
    'Page_Number',
  ].join(',');

  const lines = quotes.map((q) =>
    [
      escapeCsv(q.recordId),
      escapeCsv(q.stage),
      escapeCsv(q.criterionOrField),
      escapeCsv(q.codeOrDecision),
      escapeCsv(q.quote),
      escapeCsv(q.pageNumber),
    ].join(',')
  );

  return [header, ...lines].join('\r\n');
}

export function buildReplicationManifestCounts(
  metrics: Prisma2020FlowMetrics,
  canonicalRecordsCount: number
): ReplicationManifestCounts {
  const otherStage1Screened =
    metrics.otherStage1Screened ?? metrics.otherMethodsReportsSought + metrics.otherStage1Excluded;
  return {
    canonicalRecords: canonicalRecordsCount,
    stage1ScreenedRecords: metrics.stage1Screened + otherStage1Screened,
    fulltextReportsAssessed: metrics.fulltextReportsAssessed + metrics.otherMethodsReportsAssessed,
    studiesIncluded: metrics.totalStudiesIncluded,
    reportsOfIncludedStudies: metrics.totalReportsOfIncludedStudies,
    codingRecordsOfRecord: metrics.studiesCodedInStage4,
    otherMethodsRecordsIdentified: metrics.otherMethodsRecordsIdentified,
  };
}

export function buildReplicationManifest(params: {
  readonly archiveFormat?: 'zip' | 'json';
  readonly projectId: string;
  readonly projectName: string;
  readonly exportTimestamp: string;
  readonly protocolVersion: string;
  readonly protocolSha256: string;
  readonly stageProtocolVersions?: { readonly stage1?: string; readonly stage2?: string; readonly stage3?: string; readonly stage4?: string };
  readonly blindLock?: { readonly active: boolean; readonly withheldRecordCount: number };
  readonly counts: ReplicationManifestCounts;
  readonly fileContents: ReadonlyArray<{
    readonly path: string;
    readonly content: string;
    readonly sha256Override?: string;
    readonly sizeBytesOverride?: number;
    readonly count?: number;
    readonly unit?: 'rows' | 'reports' | 'file';
  }>;
}): ReplicationManifest {
  const files = params.fileContents.map((f) => ({
    path: f.path,
    sha256: f.sha256Override ?? sha256Hex(f.content),
    sizeBytes: f.sizeBytesOverride ?? new TextEncoder().encode(f.content).length,
    ...(f.count !== undefined ? { count: f.count } : {}),
    ...(f.unit !== undefined ? { unit: f.unit } : {}),
  }));

  return {
    manifestVersion: '1.0',
    ...(params.archiveFormat ? { archiveFormat: params.archiveFormat } : {}),
    projectId: params.projectId,
    projectName: params.projectName,
    exportTimestamp: params.exportTimestamp,
    protocolVersion: params.protocolVersion,
    protocolSha256: params.protocolSha256,
    ...(params.stageProtocolVersions ? { stageProtocolVersions: params.stageProtocolVersions } : {}),
    ...(params.blindLock ? { blindLock: params.blindLock } : {}),
    counts: params.counts,
    files,
  };
}
