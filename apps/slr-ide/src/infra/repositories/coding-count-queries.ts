import type Database from 'better-sqlite3';

export function countCurrentCodedRecordsQuery(sqlite: Database.Database, projectId: string): number {
  const row = sqlite
    .prepare(
      `SELECT COUNT(DISTINCT record_id) AS cnt
       FROM coding_records
       WHERE project_id = ?
         AND superseded_by IS NULL
         AND status IN ('VALID', 'VALID_WITH_FLAGS')
         AND COALESCE(coding_role, 'FULL_REVIEW') != 'BLIND_CORE_CHECK'`
    )
    .get(projectId) as { cnt: number } | undefined;
  return row?.cnt ?? 0;
}

export function countSupersessionsByRecordQuery(
  sqlite: Database.Database,
  projectId: string
): ReadonlyMap<string, number> {
  const rows = sqlite
    .prepare(
      `SELECT record_id AS recordId, COUNT(*) AS cnt
       FROM coding_records
       WHERE project_id = ? AND superseded_by IS NOT NULL
       GROUP BY record_id`
    )
    .all(projectId) as Array<{ recordId: string; cnt: number }>;
  return new Map(rows.map((r) => [r.recordId, r.cnt]));
}
