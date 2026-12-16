import type {
  CanonicalRecord,
  ImportBatch,
  PrismaColumn,
  RecordSource,
  SearchEntry,
} from './types';

export interface RecordProvenanceSummary {
  readonly recordId: string;
  readonly foundInDbs: ReadonlyArray<string>;
  readonly searchArms: ReadonlyArray<string>;
  readonly firstPrimaryPrismaColumn: PrismaColumn;
  readonly sourcesCount: number;
}

export function resolveRootCanonicalId(
  recordId: string,
  recordMap: ReadonlyMap<string, CanonicalRecord>
): string {
  const first = recordMap.get(recordId);
  if (!first || !first.canonicalIntoId) {
    return recordId;
  }
  let curr: string = first.canonicalIntoId;
  const visited = new Set<string>([recordId]);
  while (true) {
    if (visited.has(curr)) return recordId;
    visited.add(curr);
    const rec = recordMap.get(curr);
    if (!rec || !rec.canonicalIntoId) {
      return curr;
    }
    curr = rec.canonicalIntoId;
  }
}

export function computeRecordProvenanceMap(input: {
  readonly searches: ReadonlyArray<SearchEntry>;
  readonly batches: ReadonlyArray<ImportBatch>;
  readonly records: ReadonlyArray<CanonicalRecord>;
  readonly recordSources: ReadonlyArray<RecordSource>;
}): ReadonlyMap<string, RecordProvenanceSummary> {
  const searchById = new Map<string, SearchEntry>();
  for (const s of input.searches) searchById.set(s.id, s);

  const searchByBatchId = new Map<string, SearchEntry>();
  for (const b of input.batches) {
    const s = searchById.get(b.searchId);
    if (s) searchByBatchId.set(b.id, s);
  }

  const recordById = new Map<string, CanonicalRecord>();
  for (const r of input.records) recordById.set(r.id, r);

  const rootData = new Map<
    string,
    { dbs: string[]; arms: string[]; count: number; primaryCol?: PrismaColumn }
  >();

  for (const r of input.records) {
    if (r.canonicalIntoId === null) {
      rootData.set(r.id, { dbs: [], arms: [], count: 0 });
    }
  }

  for (const rs of input.recordSources) {
    if (!rs.recordId) continue;
    const rootId = resolveRootCanonicalId(rs.recordId, recordById);
    const entry = rootData.get(rootId);
    if (!entry) continue;

    entry.count += 1;
    const search = searchByBatchId.get(rs.batchId);
    if (search) {
      if (!entry.dbs.includes(search.sourceDb)) entry.dbs.push(search.sourceDb);
      if (!entry.arms.includes(search.searchArm)) entry.arms.push(search.searchArm);
      if (rs.status === 'PRIMARY' && !entry.primaryCol) {
        entry.primaryCol = search.prismaColumn;
      }
    }
  }

  const out = new Map<string, RecordProvenanceSummary>();
  for (const [id, entry] of rootData.entries()) {
    entry.dbs.sort();
    entry.arms.sort();
    out.set(id, {
      recordId: id,
      foundInDbs: entry.dbs,
      searchArms: entry.arms,
      firstPrimaryPrismaColumn: entry.primaryCol ?? 'DATABASES',
      sourcesCount: entry.count,
    });
  }
  return out;
}
