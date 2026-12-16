import { resolvePublisherFromDoi } from './doi-publisher';
import type { NotRetrievedReason, RetrievalStatus } from './fulltext-rules';
import { extractPdfishDoi } from './pdfish-csv';

export type UnpaywallStoredStatus =
  | 'OA_PDF'
  | 'OA_LANDING_ONLY'
  | 'OA_PREPRINT_ONLY'
  | 'OA_PDF_NOT_DOWNLOADABLE'
  | 'CLOSED'
  | 'NOT_CHECKED';

export interface DailyRetrievalPoint {
  readonly date: string;
  readonly count: number;
  readonly cumulativeCount: number;
}

export interface PublisherCount {
  readonly publisher: string;
  readonly count: number;
}

export interface YearCount {
  readonly year: string;
  readonly count: number;
}

export interface MissingOnDiskFile {
  readonly recordId: string;
  readonly shortId: string;
  readonly title: string;
  readonly fileName: string;
  readonly relativePath: string;
}

export interface RetrievalProgressReport {
  readonly reportsSought: number;
  readonly retrievedCount: number;
  readonly retrievedChecksPassedCount: number;
  readonly retrievedNeedsReviewCount: number;
  readonly stillToRetrieveCount: number;
  readonly notRetrievedCount: number;
  readonly notRetrievedByReason: Readonly<Record<string, number>>;
  readonly fileMissingOnDiskCount: number;
  readonly readyForStage2Count: number;
  readonly pdfishExportableCount: number;
  readonly stillToRetrieveMissingDoiCount: number;
  readonly retrievedPerDay: ReadonlyArray<DailyRetrievalPoint>;
  readonly retrievedLast7Days: number;
  readonly dailyPace7d: number;
  readonly estimatedFinishDate: string | null;
  readonly byUnpaywallStatus: {
    readonly oaPdf: number;
    readonly oaLandingOnly: number;
    readonly closed: number;
    readonly notChecked: number;
  };
  readonly byPublisher: ReadonlyArray<PublisherCount>;
  readonly byYear: ReadonlyArray<YearCount>;
  readonly missingOnDiskFiles: ReadonlyArray<MissingOnDiskFile>;
}

export interface ProgressSoughtRecord {
  readonly id: string;
  readonly title: string;
  readonly doi?: string | null;
  readonly doiNorm?: string | null;
  readonly year?: number | null;
  readonly authors?: string | null;
}

export interface ProgressRecordState {
  readonly status: RetrievalStatus;
  readonly notRetrievedReason: NotRetrievedReason | string | null;
  readonly activeFile: {
    readonly id: string;
    readonly fileName: string;
    readonly relativePath: string;
    readonly isMissingOnDisk?: boolean;
    readonly checksPassed?: boolean;
  } | null;
  readonly latestRetrievedAt?: string | null;
  readonly hasV2Text?: boolean;
  readonly unpaywallStatus?: UnpaywallStoredStatus;
}

export interface ComputeRetrievalProgressInput {
  readonly soughtRecords: ReadonlyArray<ProgressSoughtRecord>;
  readonly effectiveStates: ReadonlyMap<string, ProgressRecordState>;
  readonly nowMs: number;
}

export function computeRetrievalProgressReport(
  input: ComputeRetrievalProgressInput
): RetrievalProgressReport {
  const { soughtRecords, effectiveStates, nowMs } = input;
  const reportsSought = soughtRecords.length;

  let retrievedCount = 0;
  let retrievedChecksPassedCount = 0;
  let retrievedNeedsReviewCount = 0;
  let notRetrievedCount = 0;
  let readyForStage2Count = 0;
  const notRetrievedByReason: Record<string, number> = {};
  const missingOnDiskFiles: MissingOnDiskFile[] = [];

  const stillToRetrieveRecords: ProgressSoughtRecord[] = [];
  const retrievalDates: string[] = [];

  for (const record of soughtRecords) {
    const state = effectiveStates.get(record.id);
    const status = state ? state.status : 'SOUGHT';

    if (state?.activeFile?.isMissingOnDisk) {
      missingOnDiskFiles.push({
        recordId: record.id,
        shortId: record.id.slice(-8),
        title: record.title,
        fileName: state.activeFile.fileName,
        relativePath: state.activeFile.relativePath,
      });
    }

    if (status === 'RETRIEVED') {
      retrievedCount++;
      if (state?.activeFile?.checksPassed) {
        retrievedChecksPassedCount++;
      } else {
        retrievedNeedsReviewCount++;
      }
      if (
        state?.activeFile &&
        !state.activeFile.isMissingOnDisk &&
        state.hasV2Text
      ) {
        readyForStage2Count++;
      }
      if (state?.latestRetrievedAt) {
        const dateStr = state.latestRetrievedAt.slice(0, 10);
        if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
          retrievalDates.push(dateStr);
        }
      }
    } else if (status === 'NOT_RETRIEVED') {
      notRetrievedCount++;
      const reason = state?.notRetrievedReason || 'UNSPECIFIED';
      notRetrievedByReason[reason] = (notRetrievedByReason[reason] ?? 0) + 1; // invariant-ok: frequency counter
    } else {
      stillToRetrieveRecords.push(record);
    }
  }

  const stillToRetrieveCount = Math.max(
    0,
    reportsSought - retrievedCount - notRetrievedCount
  );

  // Group daily retrieval
  retrievalDates.sort();
  const dateCounts: Record<string, number> = {};
  for (const d of retrievalDates) {
    dateCounts[d] = (dateCounts[d] ?? 0) + 1; // invariant-ok: frequency counter
  }
  let runningTotal = 0;
  const retrievedPerDay: DailyRetrievalPoint[] = Object.keys(dateCounts)
    .sort()
    .map((date) => {
      const count = dateCounts[date]!;
      runningTotal += count;
      return { date, count, cumulativeCount: runningTotal };
    });

  // 7-day pace
  const sevenDaysAgoMs = nowMs - 7 * 86_400_000;
  let retrievedLast7Days = 0;
  for (const d of retrievalDates) {
    const ms = Date.parse(d + 'T00:00:00Z');
    if (!Number.isNaN(ms) && ms >= sevenDaysAgoMs && ms <= nowMs) {
      retrievedLast7Days++;
    }
  }
  const dailyPace7d = Number((retrievedLast7Days / 7).toFixed(2));
  let estimatedFinishDate: string | null = null;
  if (stillToRetrieveCount === 0) {
    estimatedFinishDate = new Date(nowMs).toISOString().slice(0, 10);
  } else if (dailyPace7d > 0) {
    const daysNeeded = Math.ceil(stillToRetrieveCount / dailyPace7d);
    const finishMs = nowMs + daysNeeded * 86_400_000;
    estimatedFinishDate = new Date(finishMs).toISOString().slice(0, 10);
  }

  // Breakdown of still-to-retrieve set
  let oaPdf = 0;
  let oaLandingOnly = 0;
  let closed = 0;
  let notChecked = 0;
  let pdfishExportableCount = 0;
  let stillToRetrieveMissingDoiCount = 0;

  const publisherCounts: Record<string, number> = {};
  const yearCounts: Record<string, number> = {};

  for (const rec of stillToRetrieveRecords) {
    if (extractPdfishDoi(rec.doiNorm, rec.doi) !== null) {
      pdfishExportableCount++;
    } else {
      stillToRetrieveMissingDoiCount++;
    }
    const st = effectiveStates.get(rec.id);
    const unpaywall = st?.unpaywallStatus ?? 'NOT_CHECKED';
    if (unpaywall === 'OA_PDF') oaPdf++;
    else if (unpaywall === 'OA_LANDING_ONLY' || unpaywall === 'OA_PREPRINT_ONLY' || unpaywall === 'OA_PDF_NOT_DOWNLOADABLE') oaLandingOnly++;
    else if (unpaywall === 'CLOSED') closed++;
    else notChecked++;

    const pub = resolvePublisherFromDoi(rec.doi);
    publisherCounts[pub] = (publisherCounts[pub] ?? 0) + 1; // invariant-ok: frequency counter

    const y = rec.year ? String(rec.year) : 'Unknown';
    yearCounts[y] = (yearCounts[y] ?? 0) + 1; // invariant-ok: frequency counter
  }

  const byPublisher: PublisherCount[] = Object.entries(publisherCounts)
    .map(([publisher, count]) => ({ publisher, count }))
    .sort((a, b) => (b.count !== a.count ? b.count - a.count : a.publisher.localeCompare(b.publisher)));

  function parseYearSortValue(yStr: string): number {
    return yStr === 'Unknown' ? -Infinity : Number(yStr);
  }

  const byYear: YearCount[] = Object.entries(yearCounts)
    .map(([year, count]) => ({ year, count }))
    .sort((a, b) => parseYearSortValue(b.year) - parseYearSortValue(a.year));

  return {
    reportsSought,
    retrievedCount,
    retrievedChecksPassedCount,
    retrievedNeedsReviewCount,
    stillToRetrieveCount,
    notRetrievedCount,
    notRetrievedByReason,
    fileMissingOnDiskCount: missingOnDiskFiles.length,
    readyForStage2Count,
    pdfishExportableCount,
    stillToRetrieveMissingDoiCount,
    retrievedPerDay,
    retrievedLast7Days,
    dailyPace7d,
    estimatedFinishDate,
    byUnpaywallStatus: { oaPdf, oaLandingOnly, closed, notChecked },
    byPublisher,
    byYear,
    missingOnDiskFiles,
  };
}

export { matchRecordIdFromFilename, matchesFullTextSearchQuery } from './retrieval-matching';
