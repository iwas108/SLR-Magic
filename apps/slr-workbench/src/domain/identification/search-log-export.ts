import type { ImportBatch, SearchEntry } from './types';

function csvEscape(value: string | number | boolean | null): string {
  if (value === null) return '';
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function renderPrismaSearchLogCsv(
  searches: ReadonlyArray<SearchEntry>,
  batches: ReadonlyArray<ImportBatch>
): string {
  const searchById = new Map<string, SearchEntry>(
    searches.map((s) => [s.id, s])
  );

  const headers = [
    'batch_id',
    'search_id',
    'source_db',
    'search_arm',
    'prisma_column',
    'platform_interface',
    'search_date',
    'search_string',
    'filters',
    'hits_reported',
    'format',
    'file_name',
    'file_sha256',
    'rows_in_file',
    'rows_invalid',
    'rows_dup_within_file',
    'rows_dup_existing',
    'rows_inserted',
    'automation_removed_count',
    'automation_removed_reason',
    'other_removed_count',
    'other_removed_reason',
    'is_legacy',
    'notes',
    'created_at',
  ];

  const lines = [headers.join(',')];
  const seenSearchIds = new Set<string>();
  for (const b of batches) {
    seenSearchIds.add(b.searchId);
    const s = searchById.get(b.searchId);
    const row = [
      b.id, b.searchId, s?.sourceDb ?? 'Other', s?.searchArm ?? 'S1', s?.prismaColumn ?? 'DATABASES',
      s?.platformInterface ?? '', s?.searchDate ?? '', s?.searchString ?? '', s?.filters ?? '',
      s?.hitsReported ?? null, b.format, b.fileName, b.fileSha256,
      b.rowsInFile, b.rowsInvalid, b.rowsDupWithinFile, b.rowsDupExisting, b.rowsInserted,
      b.automationRemovedCount, b.automationRemovedReason, b.otherRemovedCount, b.otherRemovedReason,
      b.isLegacy ? 1 : 0, b.notes || s?.notes || '', b.createdAt,
    ];
    lines.push(row.map(csvEscape).join(','));
  }

  for (const s of searches) {
    if (seenSearchIds.has(s.id)) continue;
    const row = [
      '', s.id, s.sourceDb, s.searchArm, s.prismaColumn,
      s.platformInterface ?? '', s.searchDate, s.searchString, s.filters ?? '',
      s.hitsReported !== null ? s.hitsReported : 0, '', '', '',
      0, 0, 0, 0, 0,
      0, '', 0, '',
      0, s.notes ?? '', s.createdAt,
    ];
    lines.push(row.map(csvEscape).join(','));
  }

  return `${lines.join('\n')}\n`;
}

export function assessPrismaSCompleteness(search: SearchEntry): {
  readonly complete: boolean;
  readonly missingFields: ReadonlyArray<string>;
} {
  const missing: string[] = [];
  if (!search.platformInterface?.trim()) missing.push('platformInterface');
  if (!search.searchDate?.trim()) missing.push('searchDate');
  if (!search.searchString?.trim()) missing.push('searchString');
  if (search.hitsReported === null || search.hitsReported === undefined) missing.push('hitsReported');
  return { complete: missing.length === 0, missingFields: missing };
}
