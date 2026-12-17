import type { IdentificationUseCaseDeps } from './identification-dto';

function escapeCsvField(val: string | number | null | undefined): string {
  if (val === null || val === undefined) return '';
  const s = String(val);
  if (s.includes('"') || s.includes(',') || s.includes('\n') || s.includes('\r')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportRecordsCsv(
  deps: IdentificationUseCaseDeps,
  projectId: string
): string {
  const records = deps.identification.listRecords(projectId);
  const auditEvents = deps.auditEvents.listByProject(projectId);
  const manualDoiIds = new Set(
    auditEvents
      .filter((e) => e.eventType === 'RECORD_DOI_EDITED')
      .map((e) => e.entityId)
  );

  const header = [
    'record_id',
    'title',
    'authors',
    'year',
    'venue',
    'doi',
    'doi_source',
    'status',
  ];
  const rows = records.map((r) =>
    [
      r.id,
      r.title,
      r.authors,
      r.year ?? '',
      r.venue,
      r.doi ?? '',
      r.doi ? (manualDoiIds.has(r.id) ? 'MANUAL' : 'IMPORTED') : '',
      r.canonicalIntoId ? 'MERGED' : 'CANONICAL',
    ]
      .map(escapeCsvField)
      .join(',')
  );

  return [header.join(','), ...rows].join('\r\n') + '\r\n';
}
