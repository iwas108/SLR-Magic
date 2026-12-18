import type { WorkbenchArchiveDb } from '@/domain/reporting/workbench-archive-types';
import {
  serializeRecordDossierJson,
  serializeRecordDossierMarkdown,
} from '@/domain/journey/dossier-export';
import {
  serializeJourneyFilteredJson,
  serializeJourneyRecordsCsv,
  serializeJourneySourceRowsCsv,
} from '@/domain/journey/journey-export';
import type { JourneyBucketId } from '@/domain/journey/types';
import { jsonCoreRes } from './handlers-core-records';

export function handleJourneyRoute(db: WorkbenchArchiveDb, sp: URLSearchParams): Response {
  const view = sp.get('view') ?? 'flow';
  const recId = sp.get('recordId');
  const sourceRowId = sp.get('sourceRowId');
  if (view === 'dossier' && recId) {
    const detail = db.journey.detailsByRecordId[recId];
    if (!detail) return jsonCoreRes({ error: 'Record journey detail not included in this archive variant.' }, 404);
    const isMd = sp.get('format') !== 'json';
    return new Response(isMd ? serializeRecordDossierMarkdown(detail) : serializeRecordDossierJson(detail), {
      status: 200,
      headers: {
        'Content-Type': isMd ? 'text/markdown; charset=utf-8' : 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="record-dossier-${detail.shortId}.${isMd ? 'md' : 'json'}"`,
      },
    });
  }
  if (recId || sourceRowId) {
    let targetId = recId;
    if (!targetId && sourceRowId) {
      const src = db.journey.sourceRows.find((s) => s.sourceRowId === sourceRowId);
      targetId = src?.canonicalRecordId ?? src?.recordId ?? null;
    }
    const detail = targetId ? db.journey.detailsByRecordId[targetId] : undefined;
    return detail ? jsonCoreRes(detail) : jsonCoreRes({ error: 'Record journey detail not included in this archive variant.' }, 404);
  }
  if (view === 'flow') {
    const arm = sp.get('arm') ?? 'ALL';
    if (arm === 'DATABASES') return jsonCoreRes(db.journey.flowDatabases);
    if (arm === 'OTHER_METHODS') return jsonCoreRes(db.journey.flowOtherMethods);
    return jsonCoreRes(db.journey.flowAll);
  }

  const page = Math.max(1, Number(sp.get('page') ?? 1) || 1);
  const pageSize = Math.min(200, Math.max(10, Number(sp.get('pageSize') ?? 50) || 50));
  const q = (sp.get('q') ?? '').trim().toLowerCase();

  const filterSourceRows = () => {
    const status = sp.get('status');
    const arm = sp.get('arm') ?? 'ALL';
    const removedPreSet = new Set(['DUP_WITHIN_FILE', 'DUP_EXISTING', 'REMOVED_AUTOMATION', 'INVALID']);
    return db.journey.sourceRows.filter((s) => {
      if (arm !== 'ALL' && s.prismaColumn !== arm) return false;
      if (status === 'REMOVED_PRE' && !removedPreSet.has(s.status)) return false;
      if (status && status !== 'ALL' && status !== 'REMOVED_PRE' && s.status !== status) return false;
      if (q && !`${s.rawTitle} ${s.rawAuthors} ${s.rawDoi ?? ''} ${s.sourceRowId}`.toLowerCase().includes(q)) return false;
      return true;
    });
  };

  const filterRecRows = () => {
    const scope = sp.get('scope') ?? 'canonical';
    const arm = sp.get('arm') ?? 'ALL';
    const bucket = (sp.get('bucket') ?? 'ALL') as JourneyBucketId;
    const sourceDb = sp.get('sourceDb') ?? 'ALL';
    const exclusionCode = sp.get('exclusionCode') ?? 'ALL';
    const actor = sp.get('actor') ?? 'ALL';
    const qaBand = sp.get('qaBand') ?? 'ALL';
    const codingStatus = sp.get('codingStatus') ?? 'ALL';
    const tag = sp.get('tag');
    return db.journey.records.filter((r) => {
      if (scope === 'canonical' && r.canonicalIntoId !== null && bucket !== 'post_import_merged') return false;
      if (arm !== 'ALL' && r.arm !== arm) return false;
      if (bucket !== 'ALL' && !r.buckets.includes(bucket)) return false;
      if (sourceDb !== 'ALL' && r.sourceDb !== sourceDb) return false;
      if (exclusionCode !== 'ALL' && r.primaryReason !== exclusionCode) return false;
      if (actor !== 'ALL' && r.decisionActor !== actor) return false;
      if (qaBand !== 'ALL' && r.qaBand !== qaBand) return false;
      if (codingStatus !== 'ALL' && r.codingStatus !== codingStatus) return false;
      if (tag === 'benchmark' && !r.isBenchmark) return false;
      if (q && !`${r.recordId} ${r.shortId} ${r.title} ${r.authors} ${r.doi ?? ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  };

  if (view === 'export') {
    const scope = sp.get('scope') ?? 'canonical';
    const format = sp.get('format') === 'json' ? 'json' : 'csv';
    const arm = sp.get('arm') ?? 'ALL';
    const bucket = sp.get('bucket') ?? 'ALL';
    const isSrc = scope === 'sources';
    const rows = isSrc ? filterSourceRows() : filterRecRows();
    const body = format === 'json'
      ? serializeJourneyFilteredJson({ scope, arm, bucket, total: rows.length }, rows)
      : isSrc ? serializeJourneySourceRowsCsv(rows as ReturnType<typeof filterSourceRows>) : serializeJourneyRecordsCsv(rows as ReturnType<typeof filterRecRows>);
    return new Response(body, {
      status: 200,
      headers: {
        'Content-Type': format === 'json' ? 'application/json; charset=utf-8' : 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="record-journey-${scope}.${format}"`,
      },
    });
  }

  if (view === 'sources') {
    const filtered = filterSourceRows();
    return jsonCoreRes({ items: filtered.slice((page - 1) * pageSize, page * pageSize), total: filtered.length });
  }
  const filtered = filterRecRows();
  const exclusionCodes = Array.from(
    new Set(
      db.journey.records
        .filter((r) => (r.terminalBucket === 'db_excluded_s1' || r.terminalBucket === 'db_excluded_s2') && r.primaryReason && r.primaryReason !== 'NONE')
        .map((r) => r.primaryReason as string)
    )
  ).sort();
  return jsonCoreRes({
    items: filtered.slice((page - 1) * pageSize, page * pageSize),
    total: filtered.length, page, pageSize, sourceDbs: db.journey.sourceDbs, exclusionCodes,
  });
}
