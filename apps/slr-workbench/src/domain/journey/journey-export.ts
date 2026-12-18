import type { JourneyProtocolDiffResult } from './protocol-diff';
import type { JourneyRecordRowDto, JourneySourceRowDto } from './types';

function csvCell(val: string | number): string {
  const s = String(val);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function serializeJourneyRecordsCsv(rows: readonly JourneyRecordRowDto[]): string {
  const header = [
    'record_id',
    'short_id',
    'title',
    'authors',
    'year',
    'doi',
    'arm',
    'source_db',
    'terminal_bucket',
    'terminal_label',
    'primary_reason',
    'decision_actor',
    'qa_total',
    'qa_band',
    'coding_status',
    'r_count',
    'step_summary',
  ].join(',');

  const lines = rows.map((r) => {
    const isWithheld = r.codingStatus === 'WITHHELD_D38';
    const stepSummary = r.steps.map((s) => `${s.stage}:${s.status}`).join(' | ');
    return [
      r.recordId,
      r.shortId,
      r.title,
      r.authors,
      r.year ?? '',
      r.doi ?? '',
      r.arm,
      r.sourceDb,
      r.terminalBucket,
      r.terminalLabel,
      r.primaryReason ?? '',
      r.decisionActor,
      r.qaTotal ?? '',
      r.qaBand ?? '',
      r.codingStatus,
      isWithheld ? '' : (r.rCount ?? ''),
      stepSummary,
    ]
      .map(csvCell)
      .join(',');
  });

  return [header, ...lines].join('\r\n');
}

export function serializeJourneySourceRowsCsv(rows: readonly JourneySourceRowDto[]): string {
  const header = [
    'source_row_id',
    'batch_id',
    'batch_file_name',
    'source_db',
    'search_arm',
    'prisma_column',
    'row_index',
    'raw_title',
    'raw_doi',
    'raw_authors',
    'raw_year',
    'status',
    'matched_by',
    'record_id',
    'canonical_record_id',
  ].join(',');

  const lines = rows.map((s) =>
    [
      s.sourceRowId,
      s.batchId,
      s.batchFileName,
      s.sourceDb,
      s.searchArm,
      s.prismaColumn,
      s.rowIndex,
      s.rawTitle,
      s.rawDoi ?? '',
      s.rawAuthors,
      s.rawYear ?? '',
      s.status,
      s.matchedBy ?? '',
      s.recordId ?? '',
      s.canonicalRecordId ?? '',
    ]
      .map(csvCell)
      .join(',')
  );

  return [header, ...lines].join('\r\n');
}

export function serializeJourneyFilteredJson(
  meta: { readonly scope: string; readonly arm: string; readonly bucket: string; readonly total: number },
  rows: readonly JourneyRecordRowDto[] | readonly JourneySourceRowDto[]
): string {
  const sanitized = rows.map((row) => {
    if ('recordId' in row && 'codingStatus' in row && row.codingStatus === 'WITHHELD_D38') {
      return { ...row, rCount: null };
    }
    return row;
  });
  return JSON.stringify({ meta, items: sanitized }, null, 2);
}

/** Serializes protocol version diff rows to RFC 4180 CSV. */
export function serializeJourneyProtocolDiffCsv(
  diff: JourneyProtocolDiffResult
): string {
  const header = [
    'record_id', 'short_id', 'title', 'arm', 'shifts',
    'base_protocol', 'compare_protocol', 'base_bucket', 'compare_bucket',
    'base_label', 'compare_label', 'base_reason', 'compare_reason',
    'base_actor', 'compare_actor', 'base_qa_band', 'compare_qa_band',
    'base_coding_status', 'compare_coding_status',
  ].join(',');
  const lines = diff.changedRows.map((r) =>
    [
      r.recordId, r.shortId, r.title, r.arm, r.shifts.join(' | '),
      diff.baseProtocolLabel, diff.compareProtocolLabel,
      r.baseTerminalBucket ?? '', r.compareTerminalBucket ?? '',
      r.baseTerminalLabel, r.compareTerminalLabel,
      r.baseReason ?? '', r.compareReason ?? '',
      r.baseActor ?? '', r.compareActor ?? '',
      r.baseQaBand ?? '', r.compareQaBand ?? '',
      r.baseCodingStatus ?? '', r.compareCodingStatus ?? '',
    ]
      .map(csvCell)
      .join(',')
  );
  return [header, ...lines].join('\r\n');
}
