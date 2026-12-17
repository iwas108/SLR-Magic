import type { WorkbenchArchiveDb } from '@/domain/reporting/workbench-archive-types';

export function jsonCoreRes(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

export function buildRecordDetail(db: WorkbenchArchiveDb, recId: string) {
  const rec = (db.records.items as Array<Record<string, unknown>>).find((r) => r.id === recId);
  if (!rec) return null;
  const jDet = db.journey.detailsByRecordId[recId];
  return {
    record: rec,
    provenance: {
      recordId: recId,
      foundInDbs: jDet ? Array.from(new Set(jDet.stage0Sources.map((s) => s.sourceDb))) : [],
      searchArms: jDet ? Array.from(new Set(jDet.stage0Sources.map((s) => s.searchArm))) : [],
      firstPrimaryPrismaColumn: jDet?.arm ?? 'DATABASES',
      sourcesCount: jDet?.stage0Sources.length ?? 0,
    },
    tags: jDet?.isBenchmark ? ['benchmark'] : [],
    referenceDecisions: [],
    sourceTrace: (jDet?.stage0Sources ?? []).map((s, idx) => ({
      recordSource: {
        id: `${recId}:${s.sourceRowId}:${idx}`,
        recordId: recId,
        sourceRowId: s.sourceRowId,
        status: s.status,
        matchedBy: s.status === 'PRIMARY' ? null : (s.matchedBy ?? null),
        createdAt: '',
      },
      sourceRow: { id: s.sourceRowId, rowIndex: s.rowIndex },
      batch: { fileName: s.batchFileName },
      search: { sourceDb: s.sourceDb, searchArm: s.searchArm },
    })),
    dedupeDecisions: (jDet?.dedupe.decisions ?? []).map((d) => ({
      id: d.id,
      action: d.action,
      similarityScore: d.similarityScore,
      actor: d.actor,
      reason: d.reason,
      createdAt: d.createdAt,
    })),
  };
}

export function handleRecordsListRoute(db: WorkbenchArchiveDb, sp: URLSearchParams): Response {
  const detailId = sp.get('recordId');
  if (detailId) {
    const detail = buildRecordDetail(db, detailId);
    return detail ? jsonCoreRes({ detail }) : jsonCoreRes({ error: 'Record not found' }, 404);
  }
  const q = (sp.get('query') ?? sp.get('q') ?? '').trim().toLowerCase();
  const sourceDb = sp.get('sourceDb');
  const searchArm = sp.get('searchArm');
  const status = sp.get('status') ?? 'CANONICAL';
  const tag = sp.get('tag');
  const journeyByRec = new Map(db.journey.records.map((r) => [r.recordId, r]));
  const allItems = db.records.items as Array<Record<string, unknown>>;
  const totalCanonical = allItems.filter((r) => !r.canonicalIntoId).length;
  const totalMerged = allItems.length - totalCanonical;

  const filtered = allItems
    .filter((r) => {
      if (status === 'CANONICAL' && r.canonicalIntoId) return false;
      if (status === 'MERGED' && !r.canonicalIntoId) return false;
      if (status === 'EMPTY_DOI' && (r.canonicalIntoId || String(r.doi ?? '').trim().length > 0)) return false;
      const recId = String(r.id);
      const jr = journeyByRec.get(recId);
      const jDet = db.journey.detailsByRecordId[recId];
      if (sourceDb && sourceDb !== 'ALL') {
        const dbs = jDet ? jDet.stage0Sources.map((s) => s.sourceDb) : jr ? [jr.sourceDb] : [];
        if (!dbs.includes(sourceDb)) return false;
      }
      if (searchArm && searchArm !== 'ALL') {
        const arms = jDet ? jDet.stage0Sources.map((s) => s.searchArm) : [];
        const matchesArm = arms.includes(searchArm) || jr?.arm === searchArm || (arms.length === 0 && searchArm === 'S1');
        if (!matchesArm) return false;
      }
      if (tag === 'benchmark' && !jr?.isBenchmark) return false;
      if (q) {
        const hay = `${r.id} ${r.title ?? ''} ${r.authors ?? ''} ${r.doi ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .map((r) => {
      const recId = String(r.id);
      const jr = journeyByRec.get(recId);
      const jDet = db.journey.detailsByRecordId[recId];
      return {
        ...r,
        provenance: {
          recordId: recId,
          foundInDbs: jDet ? Array.from(new Set(jDet.stage0Sources.map((s) => s.sourceDb))) : jr ? [jr.sourceDb] : [],
          searchArms: jDet ? Array.from(new Set(jDet.stage0Sources.map((s) => s.searchArm))) : ['S1'],
          firstPrimaryPrismaColumn: jr?.arm ?? 'DATABASES',
          sourcesCount: jDet?.stage0Sources.length ?? 1,
        },
        tags: jr?.isBenchmark ? ['benchmark'] : [],
      };
    });

  const benchmarkCount = db.journey.records.filter((r) => r.isBenchmark && !r.canonicalIntoId).length;
  const armSet = new Set<string>();
  for (const det of Object.values(db.journey.detailsByRecordId)) {
    for (const s of det.stage0Sources) {
      if (s.searchArm) armSet.add(s.searchArm);
    }
  }
  return jsonCoreRes({
    records: filtered.slice(0, 500),
    total: filtered.length,
    totalCanonical,
    totalMerged,
    totalRecords: allItems.length,
    sourceDbs: db.records.sourceDbs,
    searchArms: armSet.size > 0 ? Array.from(armSet).sort() : ['S1'],
    benchmarkCount,
  });
}
