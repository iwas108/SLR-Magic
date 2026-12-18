import type { MappedImportRow } from '@/domain/identification/types';
import { formatProtocol8AutomationReason } from './second-source-filter';
import type {
  SecondSourceBucketPreviewSummary,
  SecondSourceCandidateItem,
  SecondSourceFetchPreviewDto,
  SecondSourceName,
  SecondSourceSeedPreviewSummary,
} from './second-source-types';
import type { SnowballDirection } from './types';

export const SECOND_SOURCE_BUCKET_ORDER: ReadonlyArray<{
  readonly source: SecondSourceName;
  readonly direction: SnowballDirection;
}> = [
  { source: 'OPENCITATIONS', direction: 'BACKWARD' },
  { source: 'OPENCITATIONS', direction: 'FORWARD' },
  { source: 'SEMANTIC_SCHOLAR', direction: 'BACKWARD' },
  { source: 'SEMANTIC_SCHOLAR', direction: 'FORWARD' },
  { source: 'OPENALEX', direction: 'BACKWARD' },
  { source: 'OPENALEX', direction: 'FORWARD' },
];

export function buildPerSeedSummaries(params: {
  readonly seeds: ReadonlyArray<{
    readonly recordId: string;
    readonly title: string;
    readonly doi: string;
  }>;
  readonly items: ReadonlyArray<SecondSourceCandidateItem>;
  readonly seedErrorsBySeedId: ReadonlyMap<string, ReadonlyArray<string>>;
}): SecondSourceSeedPreviewSummary[] {
  return params.seeds.map((seed) => {
    const seedItems = params.items.filter((it) =>
      it.seedRecordIds.includes(seed.recordId)
    );
    const countEdge = (src: SecondSourceName, dir: SnowballDirection) =>
      seedItems.filter((it) =>
        it.seedEdges.some(
          (e) =>
            e.seedRecordId === seed.recordId &&
            e.source === src &&
            e.direction === dir
        )
      ).length;
    const missMeta = seedItems.filter(
      (it) => it.dedupeStatus === 'MISSING_METADATA'
    ).length;
    const missAbs = seedItems.filter(
      (it) => it.dedupeStatus === 'NEW' && !it.hasAbstract
    ).length;
    return {
      seedRecordId: seed.recordId,
      seedTitle: seed.title,
      seedDoi: seed.doi,
      openCitationsBackward: countEdge('OPENCITATIONS', 'BACKWARD'),
      openCitationsForward: countEdge('OPENCITATIONS', 'FORWARD'),
      semanticScholarBackward: countEdge('SEMANTIC_SCHOLAR', 'BACKWARD'),
      semanticScholarForward: countEdge('SEMANTIC_SCHOLAR', 'FORWARD'),
      openAlexBackward: countEdge('OPENALEX', 'BACKWARD'),
      openAlexForward: countEdge('OPENALEX', 'FORWARD'),
      newDoisCount: seedItems.filter((it) => it.dedupeStatus === 'NEW').length,
      alreadyPresentCount: seedItems.filter(
        (it) => it.dedupeStatus === 'ALREADY_PRESENT'
      ).length,
      filteredProtocol8Count: seedItems.filter(
        (it) => it.dedupeStatus === 'FILTERED_PROTOCOL_8'
      ).length,
      missingMetadataCount: missMeta,
      missingAbstractCount: missMeta + missAbs,
      missingMetadataOrAbstractCount: missMeta + missAbs,
      errors: params.seedErrorsBySeedId.get(seed.recordId) ?? [],
    };
  });
}

export function buildPerBucketSummaries(
  items: ReadonlyArray<SecondSourceCandidateItem>
): SecondSourceBucketPreviewSummary[] {
  return SECOND_SOURCE_BUCKET_ORDER.map(({ source, direction }) => {
    const bItems = items.filter(
      (it) =>
        it.dedupeStatus !== 'SELF_CITATION' &&
        it.seedEdges.some((e) => e.source === source && e.direction === direction)
    );
    const missMeta = bItems.filter(
      (it) => it.dedupeStatus === 'MISSING_METADATA'
    ).length;
    const missAbs = bItems.filter(
      (it) => it.dedupeStatus === 'NEW' && !it.hasAbstract
    ).length;
    return {
      source,
      direction,
      hitsReported: bItems.length,
      newCount: bItems.filter((it) => it.dedupeStatus === 'NEW').length,
      alreadyPresentCount: bItems.filter(
        (it) => it.dedupeStatus === 'ALREADY_PRESENT'
      ).length,
      filteredDocTypeCount: bItems.filter(
        (it) => it.filterOutcome === 'REMOVED_DOC_TYPE'
      ).length,
      filteredLanguageCount: bItems.filter(
        (it) => it.filterOutcome === 'REMOVED_LANGUAGE'
      ).length,
      missingMetadataCount: missMeta,
      missingAbstractCount: missMeta + missAbs,
    };
  });
}

export interface SecondSourceBatchPlan {
  readonly source: SecondSourceName;
  readonly direction: SnowballDirection;
  readonly platformInterface: string;
  readonly fileName: string;
  readonly rows: ReadonlyArray<MappedImportRow>;
  readonly removedAutomationRows: ReadonlyArray<MappedImportRow>;
  readonly automationRemovedCount: number;
  readonly automationRemovedReason: string;
  readonly hitsReported: number;
  readonly seedRecordIdsByDoi: ReadonlyMap<string, ReadonlyArray<string>>;
  readonly allSeedRecordIds: ReadonlyArray<string>;
}

function toMappedImportRow(
  item: SecondSourceCandidateItem,
  rowIndex: number
): MappedImportRow {
  const m = item.metadata;
  return {
    rowIndex,
    title: m.title ?? '',
    abstract: m.abstract ?? '',
    authors: m.authors ?? '',
    year: m.year !== null ? String(m.year) : '',
    doi: item.doi.startsWith('nodoi:') ? '' : item.doi,
    authorKeywords: '',
    indexTerms: '',
    venue: m.venue ?? '',
    documentType: item.normalizedDocumentType,
    dbRecordId: '',
    citationCount: '',
    rawRow: {
      doi: item.doi.startsWith('nodoi:') ? '' : item.doi,
      title: m.title ?? '',
      authors: m.authors ?? '',
      year: m.year !== null ? String(m.year) : '',
      venue: m.venue ?? '',
      abstract: m.abstract ?? '',
      documentType: item.normalizedDocumentType,
      metadataSource: m.metadataSource,
      filterOutcome: item.filterOutcome,
      filterReason: item.filterReason ?? '',
    },
  };
}

export function buildSecondSourceBatchPlans(
  preview: SecondSourceFetchPreviewDto
): SecondSourceBatchPlan[] {
  const plans: SecondSourceBatchPlan[] = [];
  for (const { source, direction } of SECOND_SOURCE_BUCKET_ORDER) {
    const bucketItems = preview.items.filter(
      (it) =>
        it.dedupeStatus !== 'SELF_CITATION' &&
        it.seedEdges.some((e) => e.source === source && e.direction === direction)
    );
    if (bucketItems.length === 0) continue;

    const eligibleItems = bucketItems.filter(
      (it) => it.filterOutcome === 'ELIGIBLE' && it.dedupeStatus !== 'MISSING_METADATA'
    );
    const removedItems = bucketItems.filter(
      (it) => it.filterOutcome !== 'ELIGIBLE'
    );
    if (eligibleItems.length === 0 && removedItems.length === 0) continue;
    const docRemoved = removedItems.filter(
      (it) => it.filterOutcome === 'REMOVED_DOC_TYPE'
    ).length;
    const langRemoved = removedItems.filter(
      (it) => it.filterOutcome === 'REMOVED_LANGUAGE'
    ).length;

    const seedRecordIdsByDoi = new Map<string, ReadonlyArray<string>>();
    const seedSet = new Set<string>();
    for (const it of eligibleItems) {
      const seedsForBucket = Array.from(
        new Set(
          it.seedEdges
            .filter((e) => e.source === source && e.direction === direction)
            .map((e) => e.seedRecordId)
        )
      );
      seedRecordIdsByDoi.set(it.doi, seedsForBucket);
      for (const sid of seedsForBucket) seedSet.add(sid);
    }

    plans.push({
      source,
      direction,
      platformInterface:
        source === 'OPENCITATIONS'
          ? 'OpenCitations Index v2'
          : source === 'OPENALEX'
            ? 'OpenAlex Works API'
            : 'Semantic Scholar Graph API',
      fileName: `second_source_${source.toLowerCase()}_${direction.toLowerCase()}_${preview.fetchDate}.json`,
      rows: eligibleItems.map((it, i) => toMappedImportRow(it, i + 1)),
      removedAutomationRows: removedItems.map((it, i) =>
        toMappedImportRow(it, eligibleItems.length + i + 1)
      ),
      automationRemovedCount: removedItems.length,
      automationRemovedReason: formatProtocol8AutomationReason(
        docRemoved,
        langRemoved
      ),
      hitsReported: eligibleItems.length + removedItems.length,
      seedRecordIdsByDoi,
      allSeedRecordIds: Array.from(seedSet).sort(),
    });
  }
  return plans;
}
