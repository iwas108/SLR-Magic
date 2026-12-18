import {
  buildCandidateIndex,
  matchCitationToCandidate,
  type ProjectRecordMatchCandidate,
} from './snowball-matcher';
import {
  buildPerBucketSummaries,
  buildPerSeedSummaries,
} from './second-source-batch-plan';
import { evaluateProtocol8Filter } from './second-source-filter';
import type {
  SecondSourceCandidateItem,
  SecondSourceCandidateStatus,
  SecondSourceFetchPreviewDto,
  SecondSourceMetadata,
  SecondSourceRawEdge,
  SecondSourceSeedEdge,
} from './second-source-types';

export {
  buildSecondSourceBatchPlans,
  type SecondSourceBatchPlan,
} from './second-source-batch-plan';

export function mergeMetadataForDoi(params: {
  readonly doi: string;
  readonly s2: Partial<SecondSourceMetadata> | null;
  readonly openAlex?: Partial<SecondSourceMetadata> | null;
  readonly crossref: Partial<SecondSourceMetadata> | null;
  readonly fallbackYear: number | null;
}): SecondSourceMetadata {
  const { doi, s2, openAlex, crossref, fallbackYear } = params;
  const title = s2?.title ?? openAlex?.title ?? crossref?.title ?? null;
  const authors = s2?.authors ?? openAlex?.authors ?? crossref?.authors ?? null;
  const year = s2?.year ?? openAlex?.year ?? crossref?.year ?? fallbackYear;
  const venue = s2?.venue ?? openAlex?.venue ?? crossref?.venue ?? null;
  const abstract = s2?.abstract ?? openAlex?.abstract ?? crossref?.abstract ?? null;
  const s2PublicationTypes = s2?.s2PublicationTypes ?? [];
  const crossrefType = crossref?.crossrefType ?? openAlex?.crossrefType ?? null;
  const language = crossref?.language ?? openAlex?.language ?? null;
  const metadataSource: SecondSourceMetadata['metadataSource'] = s2?.title
    ? 'SEMANTIC_SCHOLAR'
    : openAlex?.title
      ? 'OPENALEX'
      : crossref?.title
        ? 'CROSSREF'
        : 'NONE';

  return {
    doi,
    title,
    authors,
    year,
    venue,
    abstract,
    documentType: '',
    crossrefType,
    s2PublicationTypes,
    language,
    metadataSource,
  };
}

export function buildSecondSourcePreview(params: {
  readonly fetchRunId: string;
  readonly fetchDate: string;
  readonly createdAt: string;
  readonly seeds: ReadonlyArray<{
    readonly recordId: string;
    readonly title: string;
    readonly doi: string;
  }>;
  readonly seedsSkippedNoDoiCount: number;
  readonly rawEdges: ReadonlyArray<SecondSourceRawEdge>;
  readonly s2MetadataByDoi: ReadonlyMap<string, Partial<SecondSourceMetadata>>;
  readonly openAlexMetadataByDoi?: ReadonlyMap<string, Partial<SecondSourceMetadata>>;
  readonly crossrefMetadataByDoi: ReadonlyMap<string, Partial<SecondSourceMetadata>>;
  readonly seedErrorsBySeedId: ReadonlyMap<string, ReadonlyArray<string>>;
  readonly existingProjectRecords: ReadonlyArray<ProjectRecordMatchCandidate>;
  readonly enableProtocol8Filter?: boolean;
}): SecondSourceFetchPreviewDto {
  const grouped = new Map<
    string,
    { edges: SecondSourceSeedEdge[]; fallbackYear: number | null }
  >();
  for (const edge of params.rawEdges) {
    const entry = grouped.get(edge.doi) ?? { edges: [], fallbackYear: null };
    const dupEdge = entry.edges.some(
      (e) =>
        e.seedRecordId === edge.seedRecordId &&
        e.source === edge.source &&
        e.direction === edge.direction
    );
    if (!dupEdge) {
      entry.edges.push({
        seedRecordId: edge.seedRecordId,
        seedDoi: edge.seedDoi,
        source: edge.source,
        direction: edge.direction,
      });
    }
    if (entry.fallbackYear === null && edge.fallbackYear !== null) {
      entry.fallbackYear = edge.fallbackYear;
    }
    grouped.set(edge.doi, entry);
  }

  const candidateIndex = buildCandidateIndex(params.existingProjectRecords);
  const items: SecondSourceCandidateItem[] = [];
  let newDoisCount = 0;
  let alreadyPresentCount = 0;
  let selfCitationsCount = 0;
  let filteredDocTypeCount = 0;
  let filteredLanguageCount = 0;
  let missingMetadataCount = 0;
  let missingAbstractCount = 0;
  let missingMetadataOrAbstractCount = 0;

  const sortedDois = Array.from(grouped.keys()).sort();
  for (const doi of sortedDois) {
    const group = grouped.get(doi)!;
    const mergedMeta = mergeMetadataForDoi({
      doi,
      s2: params.s2MetadataByDoi.get(doi) ?? null,
      openAlex: params.openAlexMetadataByDoi?.get(doi) ?? null,
      crossref: params.crossrefMetadataByDoi.get(doi) ?? null,
      fallbackYear: group.fallbackYear,
    });
    const rawFilter = evaluateProtocol8Filter(mergedMeta);
    const filter =
      params.enableProtocol8Filter === false
        ? { ...rawFilter, eligible: true, removalKind: null, reason: null }
        : rawFilter;
    const metaWithDocType: SecondSourceMetadata = {
      ...mergedMeta,
      documentType: filter.normalizedDocumentType,
    };

    const match = matchCitationToCandidate(
      {
        doi,
        title: metaWithDocType.title ?? '',
        year: metaWithDocType.year,
        authors: metaWithDocType.authors,
      },
      candidateIndex
    );

    const seedRecordIds = Array.from(
      new Set(group.edges.map((e) => e.seedRecordId))
    );
    const isSelf = Boolean(
      match && seedRecordIds.every((sid) => sid === match.matchedRecordId)
    );

    const hasMetadata = Boolean(metaWithDocType.title);
    const hasAbstract = Boolean(metaWithDocType.abstract);
    let dedupeStatus: SecondSourceCandidateStatus;
    if (isSelf) {
      dedupeStatus = 'SELF_CITATION';
      selfCitationsCount += 1;
    } else if (!filter.eligible) {
      dedupeStatus = 'FILTERED_PROTOCOL_8';
      if (filter.removalKind === 'DOC_TYPE') filteredDocTypeCount += 1;
      else filteredLanguageCount += 1;
    } else if (match) {
      dedupeStatus = 'ALREADY_PRESENT';
      alreadyPresentCount += 1;
    } else if (!hasMetadata) {
      dedupeStatus = 'MISSING_METADATA';
      missingMetadataCount += 1;
      missingAbstractCount += 1;
      missingMetadataOrAbstractCount += 1;
    } else {
      dedupeStatus = 'NEW';
      newDoisCount += 1;
      if (!hasAbstract) {
        missingAbstractCount += 1;
        missingMetadataOrAbstractCount += 1;
      }
    }

    const filterOutcome = filter.eligible
      ? 'ELIGIBLE'
      : filter.removalKind === 'DOC_TYPE'
        ? 'REMOVED_DOC_TYPE'
        : 'REMOVED_LANGUAGE';

    items.push({
      doi,
      seedEdges: group.edges,
      sources: Array.from(new Set(group.edges.map((e) => e.source))),
      directions: Array.from(new Set(group.edges.map((e) => e.direction))),
      seedRecordIds,
      metadata: metaWithDocType,
      hasMetadata,
      hasAbstract,
      filterOutcome,
      filterReason: filter.reason,
      normalizedDocumentType: filter.normalizedDocumentType,
      dedupeStatus,
      matchedRecordId: match?.matchedRecordId ?? null,
      matchedBy: match?.matchedBy ?? null,
    });
  }

  return {
    fetchRunId: params.fetchRunId,
    fetchDate: params.fetchDate,
    status: 'PREVIEWED',
    seedsQueriedCount: params.seeds.length,
    seedsSkippedNoDoiCount: params.seedsSkippedNoDoiCount,
    totalUniqueDois: items.length,
    newDoisCount,
    alreadyPresentCount,
    selfCitationsCount,
    filteredDocTypeCount,
    filteredLanguageCount,
    filteredTotalCount: filteredDocTypeCount + filteredLanguageCount,
    missingMetadataCount,
    missingAbstractCount,
    missingMetadataOrAbstractCount,
    perSeed: buildPerSeedSummaries({
      seeds: params.seeds,
      items,
      seedErrorsBySeedId: params.seedErrorsBySeedId,
    }),
    perBucket: buildPerBucketSummaries(items),
    enableProtocol8Filter: params.enableProtocol8Filter !== false,
    items,
    createdAt: params.createdAt,
  };
}
