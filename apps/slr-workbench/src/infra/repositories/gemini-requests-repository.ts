import type { DatabaseHandle } from '../db/connection';
import type {
  GeminiRequestKind,
  GeminiRequestRecord,
  GeminiRequestStatus,
} from '@/domain/worker/gemini-requests-types';

export class SqliteGeminiRequestsRepository {
  constructor(private readonly handle: DatabaseHandle) {}

  enqueueRequest(params: {
    readonly id: string;
    readonly projectId?: string | null;
    readonly kind: GeminiRequestKind;
    readonly payloadJson: string;
    readonly createdAt: string;
  }): GeminiRequestRecord {
    const stmt = this.handle.sqlite.prepare(`
      INSERT INTO gemini_requests (
        id, project_id, kind, payload_json, status, created_at
      ) VALUES (?, ?, ?, ?, 'QUEUED', ?)
    `);
    stmt.run(
      params.id,
      params.projectId ?? null,
      params.kind,
      params.payloadJson,
      params.createdAt
    );
    return {
      id: params.id,
      projectId: params.projectId ?? null,
      kind: params.kind,
      payloadJson: params.payloadJson,
      status: 'QUEUED',
      resultJson: null,
      errorCode: null,
      errorMessage: null,
      createdAt: params.createdAt,
      startedAt: null,
      finishedAt: null,
      claimedBy: null,
      claimedAt: null,
    };
  }

  getRequest(id: string): GeminiRequestRecord | null {
    const stmt = this.handle.sqlite.prepare(`
      SELECT * FROM gemini_requests WHERE id = ?
    `);
    const row = stmt.get(id) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  listRequestsByProject(projectId: string, limit = 50): GeminiRequestRecord[] {
    const stmt = this.handle.sqlite.prepare(`
      SELECT * FROM gemini_requests
      WHERE project_id = ?
      ORDER BY created_at DESC
      LIMIT ?
    `);
    const rows = stmt.all(projectId, limit) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapRow(r));
  }

  claimNextRequest(claimedBy: string, nowIso: string, kinds?: readonly GeminiRequestKind[]): GeminiRequestRecord | null {
    if (!kinds || kinds.length === 0) {
      const stmt = this.handle.sqlite.prepare(`
        UPDATE gemini_requests
        SET status = 'RUNNING',
            started_at = ?,
            claimed_by = ?,
            claimed_at = ?
        WHERE id = (
          SELECT id FROM gemini_requests
          WHERE status = 'QUEUED'
          ORDER BY created_at ASC
          LIMIT 1
        )
        RETURNING *;
      `);
      const row = stmt.get(nowIso, claimedBy, nowIso) as Record<string, unknown> | undefined;
      return row ? this.mapRow(row) : null;
    }

    const marks = kinds.map(() => '?').join(', ');
    const stmt = this.handle.sqlite.prepare(`
      UPDATE gemini_requests
      SET status = 'RUNNING',
          started_at = ?,
          claimed_by = ?,
          claimed_at = ?
      WHERE id = (
        SELECT id FROM gemini_requests
        WHERE status = 'QUEUED' AND kind IN (` + marks + `)
        ORDER BY created_at ASC
        LIMIT 1
      )
      RETURNING *;
    `);
    const row = stmt.get(nowIso, claimedBy, nowIso, ...kinds) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  updateProgress(id: string, resultJson: string, nowIso?: string): void {
    if (nowIso) {
      const stmt = this.handle.sqlite.prepare(`
        UPDATE gemini_requests
        SET result_json = ?,
            claimed_at = ?
        WHERE id = ? AND status IN ('QUEUED', 'RUNNING')
      `);
      stmt.run(resultJson, nowIso, id);
    } else {
      const stmt = this.handle.sqlite.prepare(`
        UPDATE gemini_requests
        SET result_json = ?
        WHERE id = ? AND status IN ('QUEUED', 'RUNNING')
      `);
      stmt.run(resultJson, id);
    }
  }

  cancelRequest(id: string, nowIso: string): boolean {
    const stmt = this.handle.sqlite.prepare(`
      UPDATE gemini_requests
      SET status = 'CANCELLED',
          finished_at = ?
      WHERE id = ? AND status IN ('QUEUED', 'RUNNING')
    `);
    const res = stmt.run(nowIso, id);
    return res.changes > 0;
  }

  isRequestCancelled(id: string): boolean {
    const stmt = this.handle.sqlite.prepare(`
      SELECT status FROM gemini_requests WHERE id = ?
    `);
    const row = stmt.get(id) as { status: string } | undefined;
    return row?.status === 'CANCELLED';
  }

  findActiveRequestByKind(projectId: string | null, kind: GeminiRequestKind): GeminiRequestRecord | null {
    if (projectId) {
      const stmt = this.handle.sqlite.prepare(`
        SELECT * FROM gemini_requests
        WHERE project_id = ?
          AND kind = ?
          AND status IN ('QUEUED', 'RUNNING')
        ORDER BY created_at DESC
        LIMIT 1
      `);
      const row = stmt.get(projectId, kind) as Record<string, unknown> | undefined;
      return row ? this.mapRow(row) : null;
    }
    const stmt = this.handle.sqlite.prepare(`
      SELECT * FROM gemini_requests
      WHERE project_id IS NULL
        AND kind = ?
        AND status IN ('QUEUED', 'RUNNING')
      ORDER BY created_at DESC
      LIMIT 1
    `);
    const row = stmt.get(kind) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  listActiveRequestsByProject(projectId: string): GeminiRequestRecord[] {
    const stmt = this.handle.sqlite.prepare(`
      SELECT * FROM gemini_requests
      WHERE project_id = ?
        AND status IN ('QUEUED', 'RUNNING')
      ORDER BY created_at DESC
    `);
    const rows = stmt.all(projectId) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapRow(r));
  }

  countActiveRequests(): number {
    const stmt = this.handle.sqlite.prepare(`
      SELECT COUNT(*) as count FROM gemini_requests WHERE status IN ('QUEUED', 'RUNNING')
    `);
    const row = stmt.get() as { count: number };
    return row?.count ?? 0;
  }

  completeRequest(id: string, resultJson: string, nowIso: string): void {
    const stmt = this.handle.sqlite.prepare(`
      UPDATE gemini_requests
      SET status = 'DONE',
          result_json = ?,
          finished_at = ?
      WHERE id = ? AND status IN ('QUEUED', 'RUNNING')
    `);
    stmt.run(resultJson, nowIso, id);
  }

  failRequest(
    id: string,
    errorCode: string,
    errorMessage: string,
    nowIso: string
  ): void {
    const stmt = this.handle.sqlite.prepare(`
      UPDATE gemini_requests
      SET status = 'FAILED',
          error_code = ?,
          error_message = ?,
          finished_at = ?
      WHERE id = ? AND status IN ('QUEUED', 'RUNNING')
    `);
    stmt.run(errorCode, errorMessage, nowIso, id);
  }

  countQueuedRequests(): number {
    const stmt = this.handle.sqlite.prepare(`
      SELECT COUNT(*) as count FROM gemini_requests WHERE status = 'QUEUED'
    `);
    const row = stmt.get() as { count: number };
    return row?.count ?? 0;
  }

  resetStaleRequests(staleBeforeIso: string): number {
    const stmt = this.handle.sqlite.prepare(`
      UPDATE gemini_requests
      SET status = 'QUEUED',
          started_at = NULL,
          claimed_by = NULL,
          claimed_at = NULL
      WHERE status = 'RUNNING'
        AND (claimed_at < ? OR claimed_at IS NULL)
    `);
    const res = stmt.run(staleBeforeIso);
    return res.changes;
  }

  resetAbandonedRequests(currentPid: number): number {
    const currentClaimA = `worker-${currentPid}`;
    const currentClaimB = `worker:${currentPid}`;
    const stmt = this.handle.sqlite.prepare(`
      UPDATE gemini_requests
      SET status = 'QUEUED',
          started_at = NULL,
          claimed_by = NULL,
          claimed_at = NULL
      WHERE status = 'RUNNING'
        AND (claimed_by NOT IN (?, ?) OR claimed_by IS NULL)
    `);
    const res = stmt.run(currentClaimA, currentClaimB);
    return res.changes;
  }

  reclaimFailedUnknownKindRequest(id: string, claimedBy: string, nowIso: string): GeminiRequestRecord | null {
    const stmt = this.handle.sqlite.prepare(`
      UPDATE gemini_requests
      SET status = 'RUNNING',
          error_code = NULL,
          error_message = NULL,
          claimed_by = ?,
          claimed_at = ?,
          started_at = COALESCE(started_at, ?)
      WHERE id = ? AND status = 'FAILED' AND error_code = 'UNKNOWN_REQUEST_KIND'
      RETURNING *;
    `);
    const row = stmt.get(claimedBy, nowIso, nowIso, id) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  private mapRow(row: Record<string, unknown>): GeminiRequestRecord {
    return {
      id: String(row.id),
      projectId: row.project_id ? String(row.project_id) : null,
      kind: row.kind as GeminiRequestKind,
      payloadJson: String(row.payload_json),
      status: row.status as GeminiRequestStatus,
      resultJson: row.result_json ? String(row.result_json) : null,
      errorCode: row.error_code ? String(row.error_code) : null,
      errorMessage: row.error_message ? String(row.error_message) : null,
      createdAt: String(row.created_at),
      startedAt: row.started_at ? String(row.started_at) : null,
      finishedAt: row.finished_at ? String(row.finished_at) : null,
      claimedBy: row.claimed_by ? String(row.claimed_by) : null,
      claimedAt: row.claimed_at ? String(row.claimed_at) : null,
    };
  }
}
