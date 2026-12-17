import { assessFullTextHygiene, computeEffectiveRetrievalState, computePrismaFullTextCounts } from '@/domain/fulltext/fulltext-rules';
import { matchesFullTextSearchQuery } from '@/domain/fulltext/retrieval-progress';
import type { CanonicalRecord } from '@/domain/identification/types';
import { err, ok, type Result } from '@/domain/shared/result';
import type {
  FullTextQueueFilter,
  FullTextQueueItemDto,
  FullTextSortField,
  FullTextWorkbenchDto,
  FulltextUseCaseDeps,
  SortDirection,
  UnpaywallConfigDto,
} from './fulltext-dto';
import { getPdfishConfig } from './fulltext-pdfish-config';
import {
  compareQueueItems,
  computeFullTextFilterCounts,
  matchesFullTextQueueFilter,
} from './fulltext-sort';
import { listStage1IncludedCanonicalRecords } from './fulltext-sought-records';

export { listStage1IncludedCanonicalRecords };

const UNPAYWALL_CONFIG_KEY = 'unpaywall_config';

export function getUnpaywallConfig(deps: Pick<FulltextUseCaseDeps, 'appSettings'>): UnpaywallConfigDto {
  const stored = deps.appSettings.get<UnpaywallConfigDto>(UNPAYWALL_CONFIG_KEY);
  return { enabled: stored?.enabled ?? true, contactEmail: stored?.contactEmail ? stored.contactEmail : '' };
}

export function updateUnpaywallConfig(deps: FulltextUseCaseDeps, input: UnpaywallConfigDto): Result<UnpaywallConfigDto> {
  const config: UnpaywallConfigDto = { enabled: Boolean(input.enabled), contactEmail: input.contactEmail.trim() };
  deps.appSettings.set(UNPAYWALL_CONFIG_KEY, config, deps.clock.nowIso());
  return ok(config);
}

export function getFullTextWorkbench(
  deps: FulltextUseCaseDeps,
  projectId: string,
  options?: {
    readonly filter?: FullTextQueueFilter;
    readonly reasonFilter?: string;
    readonly query?: string;
    readonly selectedRecordId?: string;
    readonly cursor?: string | null;
    readonly limit?: number;
    readonly sortBy?: FullTextSortField;
    readonly sortDir?: SortDirection;
  }
): Result<FullTextWorkbenchDto> {
  if (!deps.projects.findById(projectId)) {
    return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  }

  const soughtRecords = listStage1IncludedCanonicalRecords(deps, projectId);
  const files = deps.fulltexts.listFiles(projectId);
  const events = deps.fulltexts.listRetrievalEvents(projectId);
  const fileChecks = deps.fulltexts.listFileChecks(projectId);
  const fileDecisions = deps.fulltexts.listFileCheckDecisions(projectId);
  const v2FileIds = deps.fulltexts.listFileIdsWithV2Text
    ? deps.fulltexts.listFileIdsWithV2Text(projectId)
    : new Set<string>();
  const fileTextSummaries = deps.fulltexts.listFileTextSummaries
    ? deps.fulltexts.listFileTextSummaries(projectId)
    : new Map<string, import('@/application/ports/fulltext-ports').FileTextSummary>();

  const attachedRecords: CanonicalRecord[] = [];
  if (files.length > 0) {
    const attachedRecordIds = new Set(files.map((f) => f.recordId));
    const soughtMap = new Map(soughtRecords.map((r) => [r.id, r]));
    for (const id of attachedRecordIds) {
      const rec = soughtMap.get(id) ?? deps.identification.findRecordById(projectId, id);
      if (rec && rec.canonicalIntoId === null) attachedRecords.push(rec);
    }
  }

  const allRecordsMap = new Map<string, CanonicalRecord>();
  for (const r of soughtRecords) allRecordsMap.set(r.id, r);
  for (const r of attachedRecords) allRecordsMap.set(r.id, r);
  const allRecords = Array.from(allRecordsMap.values());

  const checkByFileId = new Map(fileChecks.map((c) => [c.fileId, c]));
  const decisionByFileId = new Map(fileDecisions.map((d) => [d.fileId, d]));

  const availableReasons = Array.from(
    new Set(fileChecks.flatMap((c) => { try { return JSON.parse(c.reasonsJson) as string[]; } catch { return []; } }))
  ).sort();

  const defaultFilter: FullTextQueueFilter =
    soughtRecords.length === 0 && attachedRecords.length > 0
      ? 'ALL_ATTACHED'
      : 'ALL_SOUGHT';
  const filter: FullTextQueueFilter = options?.filter ?? defaultFilter;
  const reasonFilter = options?.reasonFilter?.trim();

  const filesByRecordId = new Map<string, typeof files>();
  for (const f of files) {
    const arr = filesByRecordId.get(f.recordId);
    if (arr) arr.push(f);
    else filesByRecordId.set(f.recordId, [f]);
  }
  const eventsByRecordId = new Map<string, typeof events>();
  for (const e of events) {
    const arr = eventsByRecordId.get(e.recordId);
    if (arr) arr.push(e);
    else eventsByRecordId.set(e.recordId, [e]);
  }

  const limit = options?.limit ?? 50;
  const EMPTY_FILES: typeof files = []; const EMPTY_EVENTS: typeof events = [];
  const screenedRecordIds = deps.fulltexts.getScreenedStage2PlusRecordIds(projectId);

  function toQueueItem(record: CanonicalRecord): FullTextQueueItemDto {
    const safeFiles = filesByRecordId.get(record.id) ?? EMPTY_FILES;
    const safeEvents = eventsByRecordId.get(record.id) ?? EMPTY_EVENTS;
    const latestFile = safeFiles.length > 0 ? safeFiles[safeFiles.length - 1]! : null;
    const fileDecision = latestFile ? (decisionByFileId.get(latestFile.id) ?? null) : null;
    const retrieval = computeEffectiveRetrievalState({
      recordId: record.id,
      events: safeEvents,
      files: safeFiles,
      pages: [],
      latestFileDecision: fileDecision,
    });
    const targetFile = retrieval.activeFile ?? latestFile;
    const targetDecision = targetFile ? (decisionByFileId.get(targetFile.id) ?? null) : null;
    const summary = targetFile ? fileTextSummaries.get(targetFile.id) : null;
    const extractorVersion = summary ? summary.extractorVersion : null;
    const extractedPageCount = summary ? summary.pageCount : 0;
    const needsV2 = targetFile !== null && !v2FileIds.has(targetFile.id);
    return {
      record,
      retrieval,
      fileCheck: targetFile ? (checkByFileId.get(targetFile.id) ?? null) : null,
      fileDecision: targetDecision,
      extractorVersion,
      needsV2,
      extractedPageCount,
      isScreenedStage2Plus: screenedRecordIds.has(record.id),
    };
  }

  const allItems = allRecords.map(toQueueItem);
  const filterContext = {
    soughtIdSet: new Set(soughtRecords.map((r) => r.id)),
    attachedIdSet: new Set(attachedRecords.map((r) => r.id)),
  };
  const filterCounts = computeFullTextFilterCounts({
    allItems,
    soughtRecords,
    attachedRecords,
  });

  const filteredItems = allItems.filter((item) => {
    if (!matchesFullTextQueueFilter(item, filter, filterContext)) return false;
    if (options?.query && !matchesFullTextSearchQuery(item.record, item.retrieval.activeFile?.fileName, options.query)) {
      return false;
    }
    if (reasonFilter) {
      if (!item.fileCheck) return false;
      try {
        if (!(JSON.parse(item.fileCheck.reasonsJson) as string[]).includes(reasonFilter)) return false;
      } catch { return false; }
    }
    return true;
  });

  if (options?.sortBy) {
    filteredItems.sort((a, b) => compareQueueItems(a, b, options.sortBy!, options.sortDir ?? 'asc'));
  }

  const totalCount = filteredItems.length;
  let startIndex = 0;
  if (options?.cursor) {
    const idx = filteredItems.findIndex((i) => i.record.id === options.cursor);
    if (idx >= 0) startIndex = idx;
  }
  const pageItems = filteredItems.slice(startIndex, startIndex + limit);
  const hasPrevPage = startIndex > 0;
  const hasNextPage = startIndex + limit < totalCount;
  const nextCursor = hasNextPage ? (filteredItems[startIndex + limit]?.record.id ?? null) : null;
  const prevCursor = hasPrevPage ? (filteredItems[Math.max(0, startIndex - limit)]?.record.id ?? null) : null;

  const prismaCounts = computePrismaFullTextCounts(
    soughtRecords.map((r) => {
      const rf = filesByRecordId.get(r.id) ?? EMPTY_FILES;
      const lf = rf.length > 0 ? rf[rf.length - 1]! : null;
      return computeEffectiveRetrievalState({
        recordId: r.id,
        events: eventsByRecordId.get(r.id) ?? EMPTY_EVENTS,
        files: rf,
        pages: [],
        latestFileDecision: lf ? (decisionByFileId.get(lf.id) ?? null) : null,
      });
    })
  );

  const selectedRecordId =
    options?.selectedRecordId &&
    allRecords.some((r) => r.id === options.selectedRecordId)
      ? options.selectedRecordId
      : (pageItems[0]?.record.id ?? null);

  const selectedItem =
    pageItems.find((i) => i.record.id === selectedRecordId) ??
    (filteredItems?.find((i) => i.record.id === selectedRecordId) ??
      (selectedRecordId && allRecordsMap.has(selectedRecordId) ? toQueueItem(allRecordsMap.get(selectedRecordId)!) : null));

  const selectedFileId = selectedItem?.retrieval.activeFile?.id ?? null;
  const selectedFilePages = selectedFileId
    ? deps.fulltexts.listFileTextsByFile(projectId, selectedFileId)
    : [];

  for (const item of pageItems) {
    const af = item.retrieval.activeFile;
    if (af) {
      const pages = af.id === selectedFileId ? selectedFilePages : deps.fulltexts.listFileTextsByFile(projectId, af.id);
      if (pages.length > 0) {
        (item.retrieval as { hygiene: ReturnType<typeof assessFullTextHygiene> | null }).hygiene = assessFullTextHygiene(pages);
      }
    }
  }

  if (selectedItem?.retrieval.activeFile && selectedFilePages.length > 0) {
    (selectedItem.retrieval as { hygiene: ReturnType<typeof assessFullTextHygiene> | null }).hygiene = assessFullTextHygiene(selectedFilePages);
  }

  return ok({
    prismaCounts,
    filterCounts,
    totalAttachedFiles: files.length,
    totalCount,
    items: pageItems,
    availableReasons,
    selectedRecordId,
    selectedItem: selectedItem ?? null,
    selectedFilePages,
    unpaywallConfig: getUnpaywallConfig(deps),
    pdfishConfig: getPdfishConfig(deps),
    nextCursor,
    prevCursor,
    hasNextPage,
    hasPrevPage,
    sortBy: options?.sortBy,
    sortDir: options?.sortDir,
  });
}

export { attachManualFullText } from './fulltext-manual-attach';
export { deleteFullTextFile, type DeleteFullTextFileOutput } from './fulltext-delete-file';
