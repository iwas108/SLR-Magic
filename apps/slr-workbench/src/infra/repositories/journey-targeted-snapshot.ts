import type Database from 'better-sqlite3';
import type { JourneySnapshotRecordInput } from '@/application/ports/journey-ports';
import type { RetrievalEvent, StoredFile } from '@/domain/fulltext/fulltext-rules';
import type { FileCheckDecisionRecord } from '@/domain/fulltext/pdf-checks';
import type { HumanDecision, StageResult } from '@/domain/screening/types';
import { getStageSources } from './reporting-stage-sources';

function groupBy<T>(rows: readonly T[], getKey: (r: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const r of rows) {
    const k = getKey(r);
    const arr = map.get(k);
    if (arr) arr.push(r);
    else map.set(k, [r]);
  }
  return map;
}

export function queryTargetedJourneySnapshotRecords(
  sqlite: Database.Database,
  projectId: string,
  recordIds: readonly string[],
  protocolVersionId?: string
): JourneySnapshotRecordInput[] {
  const uniqueIds = Array.from(new Set(recordIds));
  if (uniqueIds.length === 0) return [];

  const src = protocolVersionId ? getStageSources(sqlite, undefined, projectId, protocolVersionId) : null;
  const out: JourneySnapshotRecordInput[] = [];

  for (let offset = 0; offset < uniqueIds.length; offset += 250) {
    const chunk = uniqueIds.slice(offset, offset + 250);
    const placeholders = chunk.map(() => '?').join(', ');
    const chunkArgs = [projectId, ...chunk];

    const recs = sqlite
      .prepare(
        `SELECT id, title, authors, year, doi, canonical_into_id AS canonicalIntoId, primary_study_record_id AS primaryStudyRecordId
         FROM records WHERE project_id = ? AND id IN (${placeholders})`
      )
      .all(...chunkArgs) as Array<{
      id: string; title: string; authors: string; year: number | null; doi: string | null;
      canonicalIntoId: string | null; primaryStudyRecordId: string | null;
    }>;

    const tagSet = new Set(
      (sqlite
        .prepare(`SELECT record_id AS recordId FROM record_tags WHERE project_id = ? AND tag = 'benchmark' AND record_id IN (${placeholders})`)
        .all(...chunkArgs) as Array<{ recordId: string }>).map((r) => r.recordId)
    );

    const srcRows = sqlite
      .prepare(
        `SELECT rs.record_id AS recordId, rs.status, s.source_db AS sourceDb, s.prisma_column AS prismaColumn
         FROM record_sources rs
         JOIN import_batches ib ON ib.id = rs.batch_id AND ib.project_id = rs.project_id
         JOIN searches s ON s.id = ib.search_id AND s.project_id = rs.project_id
         WHERE rs.project_id = ? AND rs.record_id IN (${placeholders})
         ORDER BY ib.created_at ASC`
      )
      .all(...chunkArgs) as Array<{ recordId: string; status: string; sourceDb: string; prismaColumn: string }>;
    const srcByRec = groupBy(srcRows, (r) => r.recordId);

    const pvFilter = src
      ? ` AND r.protocol_version_id = (CASE sr.stage WHEN 'STAGE_1' THEN ? WHEN 'STAGE_2' THEN ? WHEN 'STAGE_3' THEN ? ELSE ? END)`
      : '';
    const srArgs = src ? [projectId, ...chunk, src.s1, src.s2, src.s3, protocolVersionId!] : chunkArgs;
    const stageRows = sqlite
      .prepare(
        `SELECT sr.id, sr.project_id AS projectId, sr.run_id AS runId, sr.record_id AS recordId, sr.stage,
                sr.decision, sr.primary_code AS primaryCode, sr.all_codes_json AS allCodesJson,
                sr.qa_total AS qaTotal, sr.qa_band AS qaBand, sr.needs_human AS needsHuman,
                sr.outcome_status AS outcomeStatus, sr.error_code AS errorCode, sr.created_at AS createdAt
         FROM stage_results sr
         INNER JOIN runs r ON sr.run_id = r.id
         WHERE sr.project_id = ? AND sr.record_id IN (${placeholders})
           AND sr.stage IN ('STAGE_1', 'STAGE_2', 'STAGE_3')
           AND r.run_kind NOT IN ('REPEAT_SAMPLE', 'REPEAT')${pvFilter}
         ORDER BY sr.created_at ASC, sr.rowid ASC`
      )
      .all(...srArgs) as Array<Record<string, unknown>>;

    const latestByRecStage = new Map<string, Record<string, unknown>>();
    for (const r of stageRows) {
      latestByRecStage.set(`${String(r.recordId)}::${String(r.stage)}`, r);
    }
    const s1ByRec = new Map<string, StageResult[]>();
    const s2ByRec = new Map<string, StageResult[]>();
    const s3ByRec = new Map<string, StageResult[]>();
    for (const r of latestByRecStage.values()) {
      const notAssessed = r.outcomeStatus === 'NOT_ASSESSED';
      const mapped: StageResult = {
        id: String(r.id), projectId: String(r.projectId), runId: String(r.runId), llmCallId: '',
        recordId: String(r.recordId), stage: r.stage as StageResult['stage'],
        payload: {} as StageResult['payload'], derived: {} as StageResult['derived'],
        decision: notAssessed ? null : ((r.decision as StageResult['decision']) ?? null),
        primaryCode: notAssessed ? null : ((r.primaryCode as StageResult['primaryCode']) ?? null),
        allCodes: notAssessed || !r.allCodesJson ? [] : JSON.parse(String(r.allCodesJson)),
        qaTotal: notAssessed ? null : ((r.qaTotal as number | null) ?? null),
        qaBand: notAssessed ? null : ((r.qaBand as StageResult['qaBand']) ?? null),
        needsHuman: notAssessed ? true : r.needsHuman === 1,
        needsHumanReasons: [], quoteChecks: [],
        outcomeStatus: notAssessed ? 'NOT_ASSESSED' : 'ASSESSED',
        errorCode: (r.errorCode as string | null) ?? null, createdAt: String(r.createdAt),
      };
      const target = mapped.stage === 'STAGE_1' ? s1ByRec : mapped.stage === 'STAGE_2' ? s2ByRec : s3ByRec;
      const arr = target.get(mapped.recordId) ?? [];
      arr.push(mapped);
      target.set(mapped.recordId, arr);
    }

    const humRows = sqlite
      .prepare(
        `SELECT id, project_id AS projectId, record_id AS recordId, stage, mode, sample_id AS sampleId,
                decision, primary_code AS primaryCode, all_codes_json AS allCodesJson, qa_scores_json AS qaScoresJson,
                qa_total AS qaTotal, qa_band AS qaBand, rationale, protocol_version_id AS protocolVersionId, created_at AS createdAt
         FROM human_decisions
         WHERE project_id = ? AND record_id IN (${placeholders}) AND stage IN ('STAGE_1', 'STAGE_2', 'STAGE_3') AND mode = 'STANDARD'
         ORDER BY created_at ASC, rowid ASC`
      )
      .all(...chunkArgs) as Array<Record<string, unknown>>;
    const h1ByRec = new Map<string, HumanDecision[]>();
    const h2ByRec = new Map<string, HumanDecision[]>();
    const h3ByRec = new Map<string, HumanDecision[]>();
    for (const h of humRows) {
      const mapped: HumanDecision = {
        id: String(h.id), projectId: String(h.projectId), recordId: String(h.recordId),
        stage: h.stage as HumanDecision['stage'], mode: h.mode as HumanDecision['mode'],
        sampleId: (h.sampleId as string | null) ?? null,
        decision: (h.decision as HumanDecision['decision']) ?? null,
        primaryCode: (h.primaryCode as HumanDecision['primaryCode']) ?? null,
        allCodes: h.allCodesJson ? JSON.parse(String(h.allCodesJson)) : [],
        qaScoresJson: (h.qaScoresJson as string | null) ?? null,
        qaTotal: (h.qaTotal as number | null) ?? null,
        qaBand: (h.qaBand as HumanDecision['qaBand']) ?? null,
        rationale: String(h.rationale ?? ''),
        protocolVersionId: (h.protocolVersionId as string | null) ?? null, createdAt: String(h.createdAt),
      };
      const target = mapped.stage === 'STAGE_1' ? h1ByRec : mapped.stage === 'STAGE_2' ? h2ByRec : h3ByRec;
      const arr = target.get(mapped.recordId) ?? [];
      arr.push(mapped);
      target.set(mapped.recordId, arr);
    }

    const files = sqlite
      .prepare(
        `SELECT id, project_id AS projectId, record_id AS recordId, relative_path AS relativePath,
                file_name AS fileName, file_sha256 AS fileSha256, size_bytes AS sizeBytes, page_count AS pageCount,
                matched_by AS matchedBy, created_at AS createdAt, deleted_at AS deletedAt
         FROM files WHERE project_id = ? AND record_id IN (${placeholders}) AND deleted_at IS NULL ORDER BY created_at ASC`
      )
      .all(...chunkArgs) as StoredFile[];
    const filesByRec = groupBy(files, (f) => f.recordId);

    const events = (sqlite
      .prepare(
        `SELECT id, project_id AS projectId, record_id AS recordId, status, source,
                not_retrieved_reason AS notRetrievedReason, file_id AS fileId, detail_json AS detailJson, created_at AS createdAt
         FROM retrieval_events WHERE project_id = ? AND record_id IN (${placeholders}) ORDER BY created_at ASC`
      )
      .all(...chunkArgs) as Array<RetrievalEvent & { detailJson: string | null }>).map((e) => ({
      ...e,
      detailJson: e.detailJson ?? '',
      notRetrievedReason: e.notRetrievedReason ?? null,
    }));
    const eventsByRec = groupBy(events, (e) => e.recordId);

    const fileIds = files.map((f) => f.id);
    const decByFile = new Map<string, FileCheckDecisionRecord[]>();
    if (fileIds.length > 0) {
      const fPlaceholders = fileIds.map(() => '?').join(', ');
      const fDecs = sqlite
        .prepare(
          `SELECT id, project_id AS projectId, file_id AS fileId, action, COALESCE(note, '') AS note, actor, created_at AS createdAt
           FROM file_check_decisions WHERE project_id = ? AND file_id IN (${fPlaceholders}) ORDER BY created_at ASC, id ASC`
        )
        .all(projectId, ...fileIds) as FileCheckDecisionRecord[];
      for (const d of fDecs) {
        const arr = decByFile.get(d.fileId) ?? [];
        arr.push(d);
        decByFile.set(d.fileId, arr);
      }
    }

    for (const rec of recs) {
      const recSrcs = srcByRec.get(rec.id) ?? [];
      const primarySrc = recSrcs.find((s) => s.status === 'PRIMARY') ?? recSrcs[0];
      const recFiles = filesByRec.get(rec.id) ?? [];
      out.push({
        recordId: rec.id,
        title: rec.title,
        authors: rec.authors,
        year: rec.year,
        doi: rec.doi,
        arm: primarySrc?.prismaColumn === 'OTHER_METHODS' ? 'OTHER_METHODS' : 'DATABASES',
        sourceDb: primarySrc?.sourceDb ?? 'Unknown',
        canonicalIntoId: rec.canonicalIntoId,
        primaryStudyRecordId: rec.primaryStudyRecordId,
        isBenchmark: tagSet.has(rec.id),
        s1Results: s1ByRec.get(rec.id) ?? [],
        s1Human: h1ByRec.get(rec.id) ?? [],
        s2Results: s2ByRec.get(rec.id) ?? [],
        s2Human: h2ByRec.get(rec.id) ?? [],
        s3Results: s3ByRec.get(rec.id) ?? [],
        s3Human: h3ByRec.get(rec.id) ?? [],
        retrievalEvents: eventsByRec.get(rec.id) ?? [],
        files: recFiles,
        fileCheckDecisions: recFiles.flatMap((f) => decByFile.get(f.id) ?? []),
      });
    }
  }

  return out;
}
