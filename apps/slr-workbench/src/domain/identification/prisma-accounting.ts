import { computeRecordProvenanceMap, type RecordProvenanceSummary } from './record-provenance';
import type { CanonicalRecord, ImportBatch, PrismaColumn, RecordSource, SearchEntry } from './types';

export { computeRecordProvenanceMap, type RecordProvenanceSummary, resolveRootCanonicalId } from './record-provenance';

export interface PrismaDatabaseSummary {
  readonly sourceDb: string;
  readonly batchesCount: number;
  readonly hitsReportedTotal: number;
  readonly rowsInFileTotal: number;
  readonly automationRemovedTotal: number;
  readonly otherRemovedTotal: number;
  readonly identifiedBeforeRemovalsTotal: number;
  readonly byArm: Readonly<Record<string, number>>;
}

export interface PrismaOtherMethodSummary {
  readonly searchArm: string;
  readonly batchesCount: number;
  readonly rowsInFileTotal: number;
  readonly automationRemovedTotal: number;
  readonly otherRemovedTotal: number;
  readonly identifiedBeforeRemovalsTotal: number;
}

export interface PrismaIdentificationReport {
  readonly databases: ReadonlyArray<PrismaDatabaseSummary>;
  readonly otherMethods: ReadonlyArray<PrismaOtherMethodSummary>;
  readonly duplicatesRemoved: {
    readonly total: number;
    readonly dupWithinFile: number;
    readonly dupExisting: number;
    readonly postImportMerged: number;
    readonly byMatchedBy: { readonly DOI: number; readonly TITLE_YEAR: number; readonly FUZZY_REVIEW: number; readonly MANUAL: number; readonly FUZZY_TITLE_AUTHOR?: number };
  };
  readonly databaseDuplicatesRemoved: number;
  readonly otherMethodsDuplicatesRemoved: number;
  readonly otherMethodsRecordsIdentified: number;
  readonly automationRemoved: {
    readonly total: number; readonly databaseTotal?: number; readonly otherMethodsTotal?: number;
    readonly reasons: ReadonlyArray<string>; readonly databaseReasons?: ReadonlyArray<string>; readonly otherMethodsReasons?: ReadonlyArray<string>;
  };
  readonly otherRemoved: {
    readonly total: number; readonly databaseTotal?: number; readonly otherMethodsTotal?: number;
    readonly invalidRows: number; readonly preImportRemoved: number;
    readonly reasons: ReadonlyArray<string>; readonly databaseReasons?: ReadonlyArray<string>; readonly otherMethodsReasons?: ReadonlyArray<string>;
  };
  readonly recordsScreened: number;
  readonly otherMethodsReportsSought: number;
  readonly totalCanonicalRecords: number;
  readonly databaseOverlap: Readonly<Record<string, number>>;
  readonly uniqueContributionPerDb: Readonly<Record<string, number>>;
  readonly reconciliation: {
    readonly ok: boolean; readonly expected: number; readonly actual: number;
    readonly totalRowsInFiles: number; readonly duplicatesRemoved: number; readonly invalidRows: number;
  };
  readonly hasLegacyBatches: boolean;
}

function groupBatchesByPrismaColumn(batches: ReadonlyArray<ImportBatch>, searchById: ReadonlyMap<string, SearchEntry>) {
  const dbGroups = new Map<string, { batchesCount: number; hitsReportedTotal: number; rowsInFileTotal: number; automationRemovedTotal: number; otherRemovedTotal: number; byArm: Record<string, number> }>();
  const otherGroups = new Map<string, { batchesCount: number; rowsInFileTotal: number; automationRemovedTotal: number; otherRemovedTotal: number }>();
  let totalRowsInFiles = 0, totalAutoRemoved = 0, totalPreImportOtherRemoved = 0;
  let dbAutoRemoved = 0, otherAutoRemoved = 0, dbPreImportOtherRemoved = 0, otherPreImportOtherRemoved = 0;
  const dbAutoReasons = new Set<string>(), otherAutoReasons = new Set<string>();
  const dbOtherReasons = new Set<string>(), otherOtherReasons = new Set<string>();
  const batchPrismaCol = new Map<string, PrismaColumn>();
  const seenDbSearchIds = new Set<string>();

  for (const b of batches) {
    totalRowsInFiles += b.rowsInFile;
    totalAutoRemoved += b.automationRemovedCount;
    totalPreImportOtherRemoved += b.otherRemovedCount;
    const search = searchById.get(b.searchId);
    const col: PrismaColumn = search?.prismaColumn ?? 'DATABASES';
    batchPrismaCol.set(b.id, col);
    const sourceDb = search?.sourceDb ?? 'Other';
    const arm = search?.searchArm ?? 'S1';

    if (col === 'DATABASES') {
      dbAutoRemoved += b.automationRemovedCount;
      dbPreImportOtherRemoved += b.otherRemovedCount;
      if (b.automationRemovedReason) dbAutoReasons.add(b.automationRemovedReason);
      if (b.otherRemovedReason) dbOtherReasons.add(b.otherRemovedReason);
      const g = dbGroups.get(sourceDb) ?? { batchesCount: 0, hitsReportedTotal: 0, rowsInFileTotal: 0, automationRemovedTotal: 0, otherRemovedTotal: 0, byArm: {} };
      g.batchesCount += 1;
      if (search && search.hitsReported !== null) {
        if (!seenDbSearchIds.has(search.id)) {
          g.hitsReportedTotal += search.hitsReported;
          seenDbSearchIds.add(search.id);
        }
      } else {
        g.hitsReportedTotal += b.rowsInFile;
      }
      g.rowsInFileTotal += b.rowsInFile;
      g.automationRemovedTotal += b.automationRemovedCount;
      g.otherRemovedTotal += b.otherRemovedCount;
      g.byArm[arm] = (g.byArm[arm] ?? 0) + b.rowsInFile; // invariant-ok: map accumulator fallback
      dbGroups.set(sourceDb, g);
    } else {
      otherAutoRemoved += b.automationRemovedCount;
      otherPreImportOtherRemoved += b.otherRemovedCount;
      if (b.automationRemovedReason) otherAutoReasons.add(b.automationRemovedReason);
      if (b.otherRemovedReason) otherOtherReasons.add(b.otherRemovedReason);
      const g = otherGroups.get(arm) ?? { batchesCount: 0, rowsInFileTotal: 0, automationRemovedTotal: 0, otherRemovedTotal: 0 };
      g.batchesCount += 1;
      g.rowsInFileTotal += b.rowsInFile;
      g.automationRemovedTotal += b.automationRemovedCount;
      g.otherRemovedTotal += b.otherRemovedCount;
      otherGroups.set(arm, g);
    }
  }
  return {
    dbGroups, otherGroups, batchPrismaCol,
    totalRowsInFiles, totalAutoRemoved, totalPreImportOtherRemoved,
    dbAutoRemoved, otherAutoRemoved, dbPreImportOtherRemoved, otherPreImportOtherRemoved,
    dbAutoReasons, otherAutoReasons, dbOtherReasons, otherOtherReasons,
  };
}

function classifyRecordSources(
  recordSources: ReadonlyArray<RecordSource>,
  batchPrismaCol: ReadonlyMap<string, PrismaColumn>,
  mergedRecordIds: ReadonlySet<string>,
) {
  let dbDupWithinFile = 0, dbDupExisting = 0, otherDupWithinFile = 0, otherDupExisting = 0;
  let dbPostImportMerged = 0, otherPostImportMerged = 0, otherInvalidRows = 0, invalidRows = 0;
  const byMatchedBy: Record<string, number> = { DOI: 0, TITLE_YEAR: 0, FUZZY_REVIEW: 0, MANUAL: 0, FUZZY_TITLE_AUTHOR: 0 };

  for (const rs of recordSources) {
    const col = batchPrismaCol.get(rs.batchId) ?? 'DATABASES';
    if (rs.status === 'INVALID') {
      invalidRows += 1;
      if (col === 'OTHER_METHODS') otherInvalidRows += 1;
      continue;
    }
    const m = rs.matchedBy ?? 'DOI';
    if (rs.status === 'DUP_WITHIN_FILE') {
      if (col === 'OTHER_METHODS') otherDupWithinFile += 1; else dbDupWithinFile += 1;
      byMatchedBy[m] = (byMatchedBy[m] as number) + 1;
    } else if (rs.status === 'DUP_EXISTING') {
      if (col === 'OTHER_METHODS') otherDupExisting += 1; else dbDupExisting += 1;
      byMatchedBy[m] = (byMatchedBy[m] as number) + 1;
    } else if (rs.status === 'PRIMARY' && rs.recordId && mergedRecordIds.has(rs.recordId)) {
      if (col === 'OTHER_METHODS') otherPostImportMerged += 1; else dbPostImportMerged += 1;
      byMatchedBy['FUZZY_REVIEW'] = (byMatchedBy['FUZZY_REVIEW'] as number) + 1;
    }
  }

  const databaseDuplicatesRemoved = dbDupWithinFile + dbDupExisting + dbPostImportMerged;
  const otherMethodsDuplicatesRemoved = otherDupWithinFile + otherDupExisting + otherPostImportMerged;
  return {
    dbDupWithinFile, dbDupExisting, otherDupWithinFile, otherDupExisting,
    postImportMerged: dbPostImportMerged + otherPostImportMerged,
    databaseDuplicatesRemoved, otherMethodsDuplicatesRemoved,
    duplicatesRemovedTotal: databaseDuplicatesRemoved + otherMethodsDuplicatesRemoved,
    invalidRows, otherInvalidRows, byMatchedBy,
  };
}

function aggregateCanonicalProvenance(provMap: ReadonlyMap<string, RecordProvenanceSummary>) {
  let recordsScreened = 0, otherMethodsReportsSought = 0, totalCanonicalRecords = 0;
  const databaseOverlap: Record<string, number> = {};
  const uniqueContributionPerDb: Record<string, number> = {};
  for (const prov of provMap.values()) {
    totalCanonicalRecords += 1;
    if (prov.firstPrimaryPrismaColumn === 'DATABASES') recordsScreened += 1;
    else otherMethodsReportsSought += 1;
    const comboKey = prov.foundInDbs.length > 0 ? prov.foundInDbs.join(' + ') : 'Unknown';
    databaseOverlap[comboKey] = (databaseOverlap[comboKey] ?? 0) + 1; // invariant-ok: map accumulator fallback
    if (prov.foundInDbs.length === 1) {
      const onlyDb = prov.foundInDbs[0]!;
      uniqueContributionPerDb[onlyDb] = (uniqueContributionPerDb[onlyDb] ?? 0) + 1; // invariant-ok: map accumulator fallback
    }
  }
  return { recordsScreened, otherMethodsReportsSought, totalCanonicalRecords, databaseOverlap, uniqueContributionPerDb };
}

export function computePrismaIdentification(input: {
  readonly searches: ReadonlyArray<SearchEntry>;
  readonly batches: ReadonlyArray<ImportBatch>;
  readonly records: ReadonlyArray<CanonicalRecord>;
  readonly recordSources: ReadonlyArray<RecordSource>;
  readonly provMap?: ReadonlyMap<string, RecordProvenanceSummary>;
}): PrismaIdentificationReport {
  const searchById = new Map(input.searches.map((s) => [s.id, s]));
  const mergedRecordIds = new Set(input.records.filter((r) => r.canonicalIntoId !== null).map((r) => r.id));
  const provMap = input.provMap ?? computeRecordProvenanceMap(input);

  const grouped = groupBatchesByPrismaColumn(input.batches, searchById);
  const dup = classifyRecordSources(input.recordSources, grouped.batchPrismaCol, mergedRecordIds);
  const prov = aggregateCanonicalProvenance(provMap);

  let otherMethodsRecordsIdentified = 0;
  for (const g of grouped.otherGroups.values()) {
    otherMethodsRecordsIdentified += g.rowsInFileTotal + g.automationRemovedTotal + g.otherRemovedTotal;
  }
  const expectedCanonical = grouped.totalRowsInFiles - dup.duplicatesRemovedTotal - dup.invalidRows;

  return {
    databases: Array.from(grouped.dbGroups.entries()).map(([sourceDb, g]) => ({
      sourceDb, ...g, identifiedBeforeRemovalsTotal: g.rowsInFileTotal + g.automationRemovedTotal + g.otherRemovedTotal,
    })),
    otherMethods: Array.from(grouped.otherGroups.entries()).map(([searchArm, g]) => ({
      searchArm, ...g, identifiedBeforeRemovalsTotal: g.rowsInFileTotal + g.automationRemovedTotal + g.otherRemovedTotal,
    })),
    duplicatesRemoved: {
      total: dup.duplicatesRemovedTotal,
      dupWithinFile: dup.dbDupWithinFile + dup.otherDupWithinFile,
      dupExisting: dup.dbDupExisting + dup.otherDupExisting,
      postImportMerged: dup.postImportMerged,
      byMatchedBy: dup.byMatchedBy as unknown as PrismaIdentificationReport['duplicatesRemoved']['byMatchedBy'],
    },
    databaseDuplicatesRemoved: dup.databaseDuplicatesRemoved,
    otherMethodsDuplicatesRemoved: dup.otherMethodsDuplicatesRemoved,
    otherMethodsRecordsIdentified,
    automationRemoved: {
      total: grouped.totalAutoRemoved, databaseTotal: grouped.dbAutoRemoved, otherMethodsTotal: grouped.otherAutoRemoved,
      reasons: Array.from(new Set([...grouped.dbAutoReasons, ...grouped.otherAutoReasons])),
      databaseReasons: Array.from(grouped.dbAutoReasons), otherMethodsReasons: Array.from(grouped.otherAutoReasons),
    },
    otherRemoved: {
      total: grouped.totalPreImportOtherRemoved + dup.invalidRows,
      databaseTotal: grouped.dbPreImportOtherRemoved + (dup.invalidRows - dup.otherInvalidRows),
      otherMethodsTotal: grouped.otherPreImportOtherRemoved + dup.otherInvalidRows,
      invalidRows: dup.invalidRows, preImportRemoved: grouped.totalPreImportOtherRemoved,
      reasons: Array.from(new Set([...grouped.dbOtherReasons, ...grouped.otherOtherReasons])),
      databaseReasons: Array.from(grouped.dbOtherReasons), otherMethodsReasons: Array.from(grouped.otherOtherReasons),
    },
    ...prov,
    reconciliation: {
      ok: expectedCanonical === prov.totalCanonicalRecords,
      expected: expectedCanonical, actual: prov.totalCanonicalRecords,
      totalRowsInFiles: grouped.totalRowsInFiles, duplicatesRemoved: dup.duplicatesRemovedTotal, invalidRows: dup.invalidRows,
    },
    hasLegacyBatches: input.batches.some((b) => b.isLegacy),
  };
}
