import type { SearchEntry, ImportBatch } from '@/domain/identification/types';
import { stripPathToBasename } from './bundle-security';
export { generateValidationResultsCsv } from './validation-results-export';

function escapeCsv(val: string | number | boolean): string {
  const str = String(val);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export interface SearchAndImportLogRow {
  readonly search: SearchEntry;
  readonly batch: ImportBatch;
}

export function generateSearchAndImportLogCsv(
  rows: ReadonlyArray<SearchAndImportLogRow>
): string {
  const headers = [
    'Search_ID',
    'Source_Database',
    'Search_Arm',
    'PRISMA_Column',
    'Platform_Interface',
    'Search_Date',
    'Search_String',
    'Filters',
    'Hits_Reported',
    'Batch_ID',
    'Format',
    'File_Name',
    'File_SHA256',
    'Rows_In_File',
    'Rows_Invalid',
    'Rows_Dup_Within_File',
    'Rows_Dup_Existing',
    'Rows_Inserted',
    'Automation_Removed_Count',
    'Automation_Removed_Reason',
    'Other_Removed_Count',
    'Other_Removed_Reason',
    'Created_At',
  ];

  const lines = rows.map((r) =>
    [
      escapeCsv(r.search.id),
      escapeCsv(r.search.sourceDb),
      escapeCsv(r.search.searchArm),
      escapeCsv(r.search.prismaColumn),
      escapeCsv(r.search.platformInterface),
      escapeCsv(r.search.searchDate),
      escapeCsv(r.search.searchString),
      escapeCsv(r.search.filters ?? ''),
      escapeCsv(r.search.hitsReported ?? 0), // invariant-ok: reported hits default for missing search
      escapeCsv(r.batch.id),
      escapeCsv(r.batch.format),
      escapeCsv(stripPathToBasename(r.batch.fileName)),
      escapeCsv(r.batch.fileSha256),
      escapeCsv(r.batch.rowsInFile),
      escapeCsv(r.batch.rowsInvalid),
      escapeCsv(r.batch.rowsDupWithinFile),
      escapeCsv(r.batch.rowsDupExisting),
      escapeCsv(r.batch.rowsInserted),
      escapeCsv(r.batch.automationRemovedCount),
      escapeCsv(r.batch.automationRemovedReason),
      escapeCsv(r.batch.otherRemovedCount),
      escapeCsv(r.batch.otherRemovedReason),
      escapeCsv(r.batch.createdAt),
    ].join(',')
  );

  return [headers.join(','), ...lines].join('\r\n');
}

export interface DeduplicationLogRow {
  readonly recordId: string;
  readonly identificationArm?: 'DATABASES' | 'OTHER_METHODS';
  readonly title: string;
  readonly year: number | null;
  readonly doi: string | null;
  readonly matchedBy: string | null;
  readonly status: string;
  readonly canonicalIntoId: string | null;
  readonly createdAt: string;
}

export function generateDeduplicationLogCsv(
  rows: ReadonlyArray<DeduplicationLogRow>
): string {
  const headers = [
    'Record_ID',
    'Identification_Arm',
    'Title',
    'Year',
    'DOI',
    'Matched_By',
    'Status',
    'Canonical_Record_ID',
    'Created_At',
  ];

  const lines = rows.map((r) =>
    [
      escapeCsv(r.recordId),
      escapeCsv(r.identificationArm ?? 'DATABASES'),
      escapeCsv(r.title),
      escapeCsv(r.year ?? ''),
      escapeCsv(r.doi ?? ''),
      escapeCsv(r.matchedBy ?? 'NONE'),
      escapeCsv(r.status),
      escapeCsv(r.canonicalIntoId ?? ''),
      escapeCsv(r.createdAt),
    ].join(',')
  );

  return [headers.join(','), ...lines].join('\r\n');
}

export interface RmnSynthesisRow {
  readonly studyId: string;
  readonly recordId: string;
  readonly title: string;
  readonly authors: string | null;
  readonly year: number | null;
  readonly doi?: string | null;
  readonly venue?: string | null;
  readonly statusLatency: string;
  readonly statusMemory: string;
  readonly statusEnergy: string;
  readonly statusThermal: string;
  readonly statusNetwork: string;
  readonly statusComputeUtil: string;
  readonly statusSizeMass: string;
  readonly lowestTwinTier?: string | null;
  readonly agriLabel?: string | null;
  readonly fullFootprint?: boolean | null;
  readonly hilFlag?: boolean | null;
}

export function generateRmnSynthesisCsv(
  rows: ReadonlyArray<RmnSynthesisRow>
): string {
  const headers = [
    'Study_ID',
    'Record_ID',
    'Title',
    'Year',
    'DOI',
    'Authors',
    'Venue',
    'Status_Latency',
    'Status_Memory',
    'Status_Energy',
    'Status_Thermal',
    'Status_Network',
    'Status_Compute_Util',
    'Status_Size_Mass',
    'Lowest_Twin_Tier',
    'Agri_Label',
    'Full_Footprint',
    'HIL_Flag',
  ];

  const lines = rows.map((r) =>
    [
      escapeCsv(r.studyId),
      escapeCsv(r.recordId),
      escapeCsv(r.title),
      escapeCsv(r.year ?? ''),
      escapeCsv(r.doi ?? ''),
      escapeCsv(r.authors ?? ''),
      escapeCsv(r.venue ?? ''),
      escapeCsv(r.statusLatency),
      escapeCsv(r.statusMemory),
      escapeCsv(r.statusEnergy),
      escapeCsv(r.statusThermal),
      escapeCsv(r.statusNetwork),
      escapeCsv(r.statusComputeUtil),
      escapeCsv(r.statusSizeMass),
      escapeCsv(r.lowestTwinTier ?? ''),
      escapeCsv(r.agriLabel ?? ''),
      escapeCsv(r.fullFootprint ?? ''),
      escapeCsv(r.hilFlag ?? ''),
    ].join(',')
  );

  return [headers.join(','), ...lines].join('\r\n');
}
