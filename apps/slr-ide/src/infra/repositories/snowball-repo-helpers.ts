import { resolveSeedChaseState } from '@/domain/snowballing/bulk-chase';
import type {
  SnowballBulkChaseRef,
  SnowballDirection,
  SnowballIterationDto,
  SnowballLinkDto,
  SnowballSeedSummary,
} from '@/domain/snowballing/types';

export interface SeedLinkInfo {
  readonly backward: number;
  readonly forward: number;
  readonly backwardDate: string | null;
  readonly forwardDate: string | null;
}

export function buildSeedSummaries(params: {
  readonly records: ReadonlyArray<{
    readonly id: string;
    readonly title: string;
    readonly authors: string | null;
    readonly year: number | null;
    readonly doi: string | null;
  }>;
  readonly benchmarks: ReadonlySet<string>;
  readonly humanStage2Includes: ReadonlySet<string>;
  readonly linkInfoMap: ReadonlyMap<string, SeedLinkInfo>;
  readonly bulkChaseMap?: ReadonlyMap<
    string,
    {
      readonly backward: SnowballBulkChaseRef | null;
      readonly forward: SnowballBulkChaseRef | null;
    }
  >;
  readonly seedNoteMap?: ReadonlyMap<
    string,
    { readonly note: string; readonly createdAt: string }
  >;
}): SnowballSeedSummary[] {
  const {
    records,
    benchmarks,
    humanStage2Includes,
    linkInfoMap,
    bulkChaseMap,
    seedNoteMap,
  } = params;
  const summaries: SnowballSeedSummary[] = [];

  for (const rec of records) {
    // Must Hold 1: Seeds are strictly records whose Stage 2 inclusion a human has confirmed
    if (!humanStage2Includes.has(rec.id)) continue;

    const info = linkInfoMap.get(rec.id) ?? {
      backward: 0,
      forward: 0,
      backwardDate: null,
      forwardDate: null,
    };
    const bulk = bulkChaseMap?.get(rec.id);
    const noteEntry = seedNoteMap?.get(rec.id);
    const chaseState = resolveSeedChaseState({
      linkBackwardDate: info.backwardDate,
      linkForwardDate: info.forwardDate,
      bulkBackward: bulk?.backward ?? null,
      bulkForward: bulk?.forward ?? null,
    });

    summaries.push({
      recordId: rec.id,
      title: rec.title,
      authors: rec.authors,
      year: rec.year,
      doi: rec.doi,
      isBenchmark: benchmarks.has(rec.id),
      decision: 'INCLUDE (Human)',
      backwardCount: info.backward,
      forwardCount: info.forward,
      totalCitationsFound: info.backward + info.forward,
      backwardImportDate: chaseState.backwardImportDate,
      forwardImportDate: chaseState.forwardImportDate,
      isChased: chaseState.isChased,
      backwardBulkChase: bulk?.backward ?? null,
      forwardBulkChase: bulk?.forward ?? null,
      seedNote: noteEntry?.note ?? null,
      seedNoteUpdatedAt: noteEntry?.createdAt ?? null,
    });
  }

  return summaries;
}

export function buildIterationDtos(params: {
  readonly iterations: ReadonlyArray<{
    readonly id: string;
    readonly iterationNumber: number;
    readonly direction: string;
    readonly batchId: string;
    readonly notes: string;
    readonly createdAt: string;
  }>;
  readonly links: ReadonlyArray<{
    readonly iterationId: string;
    readonly seedRecordId: string;
    readonly foundRecordId: string;
  }>;
  readonly primaryRecordIds: ReadonlySet<string>;
  readonly recordTitles: ReadonlyMap<string, string>;
}): SnowballIterationDto[] {
  const { iterations, links, primaryRecordIds, recordTitles } = params;

  return iterations.map((it) => {
    const itLinks = links.filter((l) => l.iterationId === it.id);
    let newCount = 0;
    let dupCount = 0;
    for (const l of itLinks) {
      if (primaryRecordIds.has(`${it.batchId}:${l.foundRecordId}`)) {
        newCount++;
      } else {
        dupCount++;
      }
    }
    const firstSeedId = itLinks[0]?.seedRecordId;
    const seedTitle = firstSeedId ? recordTitles.get(firstSeedId) : undefined;
    const seedRecordIds = Array.from(new Set(itLinks.map((l) => l.seedRecordId)));

    return {
      id: it.id,
      iterationNumber: it.iterationNumber,
      direction: it.direction as SnowballDirection,
      batchId: it.batchId,
      notes: it.notes,
      createdAt: it.createdAt,
      linksCount: itLinks.length,
      newRecordsCount: newCount,
      duplicateRecordsCount: dupCount,
      seedRecordId: firstSeedId,
      seedTitle,
      seedRecordIds,
    };
  });
}

export function buildLinkDtos(params: {
  readonly rawLinks: ReadonlyArray<{
    readonly id: string;
    readonly iterationId: string;
    readonly seedRecordId: string;
    readonly foundRecordId: string;
    readonly direction: string;
    readonly createdAt: string;
  }>;
  readonly iterations: ReadonlyMap<
    string,
    { readonly number: number; readonly batchId: string }
  >;
  readonly records: ReadonlyMap<
    string,
    {
      readonly title: string;
      readonly authors: string | null;
      readonly year: number | null;
      readonly doi: string | null;
    }
  >;
  readonly primarySources: ReadonlySet<string>;
}): SnowballLinkDto[] {
  const { rawLinks, iterations, records, primarySources } = params;

  return rawLinks.map((l) => {
    const it = iterations.get(l.iterationId);
    const seedRec = records.get(l.seedRecordId);
    const foundRec = records.get(l.foundRecordId);
    const isNew = it
      ? primarySources.has(`${it.batchId}:${l.foundRecordId}`)
      : false;

    return {
      id: l.id,
      iterationId: l.iterationId,
      iterationNumber: it?.number ?? 1,
      seedRecordId: l.seedRecordId,
      seedTitle: seedRec?.title ?? 'Unknown Seed',
      foundRecordId: l.foundRecordId,
      foundTitle: foundRec?.title ?? 'Unknown Record',
      foundAuthors: foundRec?.authors ?? null,
      foundYear: foundRec?.year ?? null,
      foundDoi: foundRec?.doi ?? null,
      direction: l.direction as SnowballDirection,
      isNewRecord: isNew,
      createdAt: l.createdAt,
    };
  });
}
