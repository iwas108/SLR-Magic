import type { CodingRecordEntity } from '../coding/types';
import { resolveRootCanonicalId } from '../identification/record-provenance';
import type {
  CanonicalRecord,
  ImportBatch,
  RecordSource,
  SearchEntry,
} from '../identification/types';

export const D38_ALLOWED_SEARCH_ARMS = [
  'BACKWARD_CITATION',
  'FORWARD_CITATION',
  'GS1',
  'GS2',
] as const;

export const D38_EXCLUDED_RECORD_ID_SUFFIXES = ['4HCEGGZ7'] as const;

const ALLOWED_SOURCE_STATUSES = new Set<string>([
  'PRIMARY',
  'DUP_EXISTING',
  'DUP_WITHIN_FILE',
  'POST_IMPORT_MERGED',
]);

const ALLOWED_ARMS_SET = new Set<string>(D38_ALLOWED_SEARCH_ARMS);

export function matchesExcludedIdSuffix(
  recordId: string,
  suffixes: readonly string[]
): boolean {
  const upperId = recordId.trim().toUpperCase();
  if (!upperId) return false;
  for (const raw of suffixes) {
    const clean = raw.trim().toUpperCase();
    if (!clean) continue;
    if (upperId === clean || upperId.endsWith(clean)) return true;
  }
  return false;
}

export function findExposedBeforeCutoffRecordIds(
  codingRecords: ReadonlyArray<Pick<CodingRecordEntity, 'recordId' | 'coderType' | 'createdAt'>>,
  exposureCutoffMs: number
): ReadonlySet<string> {
  const exposed = new Set<string>();
  for (const rec of codingRecords) {
    if (rec.coderType !== 'AI') continue;
    const ms = Date.parse(rec.createdAt);
    if (Number.isFinite(ms) && ms < exposureCutoffMs) {
      exposed.add(rec.recordId);
    }
  }
  return exposed;
}

export function classifyD38OtherMethodsArmRecordIds(input: {
  readonly searches: ReadonlyArray<SearchEntry>;
  readonly batches: ReadonlyArray<ImportBatch>;
  readonly records: ReadonlyArray<CanonicalRecord>;
  readonly recordSources: ReadonlyArray<RecordSource>;
}): ReadonlySet<string> {
  const searchById = new Map<string, SearchEntry>();
  for (const s of input.searches) searchById.set(s.id, s);

  const searchByBatchId = new Map<string, SearchEntry>();
  for (const b of input.batches) {
    const search = searchById.get(b.searchId);
    if (search) searchByBatchId.set(b.id, search);
  }

  const recordById = new Map<string, CanonicalRecord>();
  const canonicalStudyIds = new Set<string>();
  for (const r of input.records) {
    recordById.set(r.id, r);
    if (r.canonicalIntoId === null && !r.primaryStudyRecordId) {
      canonicalStudyIds.add(r.id);
    }
  }

  const tracking = new Map<
    string,
    { hasDatabaseSource: boolean; rootPrimarySearch?: SearchEntry; anyPrimarySearch?: SearchEntry }
  >();

  for (const rs of input.recordSources) {
    if (!rs.recordId || !ALLOWED_SOURCE_STATUSES.has(rs.status)) continue;
    const rootId = resolveRootCanonicalId(rs.recordId, recordById);
    if (!canonicalStudyIds.has(rootId)) continue;
    const search = searchByBatchId.get(rs.batchId);
    if (!search) continue;

    let entry = tracking.get(rootId);
    if (!entry) {
      entry = { hasDatabaseSource: false };
      tracking.set(rootId, entry);
    }
    if (
      search.prismaColumn === 'DATABASES' ||
      search.searchArm === 'S1' ||
      search.searchArm === 'S2'
    ) {
      entry.hasDatabaseSource = true;
    }
    if (rs.status === 'PRIMARY') {
      if (rs.recordId === rootId && !entry.rootPrimarySearch) {
        entry.rootPrimarySearch = search;
      } else if (!entry.anyPrimarySearch) {
        entry.anyPrimarySearch = search;
      }
    }
  }

  const qualifying = new Set<string>();
  for (const [rootId, entry] of tracking.entries()) {
    if (entry.hasDatabaseSource) continue;
    const primary = entry.rootPrimarySearch ?? entry.anyPrimarySearch;
    if (!primary) continue;
    if (primary.prismaColumn !== 'OTHER_METHODS') continue;
    if (!ALLOWED_ARMS_SET.has(primary.searchArm)) continue;
    qualifying.add(rootId);
  }
  return qualifying;
}

export function filterD38PoolRecordIds(params: {
  readonly stage4IncludedRecords: ReadonlyArray<Pick<CanonicalRecord, 'id' | 'canonicalIntoId' | 'primaryStudyRecordId'>>;
  readonly qualifyingArmRecordIds: ReadonlySet<string>;
  readonly pilotRecordIds: ReadonlySet<string>;
  readonly supersededSampleMemberIds: ReadonlySet<string>;
  readonly exposedBeforeCutoffIds: ReadonlySet<string>;
  readonly excludedIdSuffixes?: readonly string[];
}): string[] {
  const suffixes = params.excludedIdSuffixes ?? D38_EXCLUDED_RECORD_ID_SUFFIXES;
  const out: string[] = [];
  for (const rec of params.stage4IncludedRecords) {
    if (rec.canonicalIntoId !== null || rec.primaryStudyRecordId) continue;
    if (!params.qualifyingArmRecordIds.has(rec.id)) continue;
    if (params.pilotRecordIds.has(rec.id)) continue;
    if (params.supersededSampleMemberIds.has(rec.id)) continue;
    if (params.exposedBeforeCutoffIds.has(rec.id)) continue;
    if (matchesExcludedIdSuffix(rec.id, suffixes)) continue;
    out.push(rec.id);
  }
  return out;
}
