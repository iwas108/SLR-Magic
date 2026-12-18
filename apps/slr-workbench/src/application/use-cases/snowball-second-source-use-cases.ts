import { isEdgeDtCodebook } from '@/domain/coding/generic-consistency-dsl';
import type { CodebookDef } from '@/domain/coding/validate';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import { normalizeDoi } from '@/domain/identification/normalizer';
import { parseOpenAlexWorksList } from '@/domain/snowballing/openalex-parser';
import { buildSecondSourcePreview } from '@/domain/snowballing/second-source-engine';
import { parseCrossrefWork, parseOpenCitationsEdges, parseSemanticScholarEdges, parseSemanticScholarPaper } from '@/domain/snowballing/second-source-parsers';
import type { SecondSourceFetchPreviewDto, SecondSourceMetadata, SecondSourceName, SecondSourceRawEdge } from '@/domain/snowballing/second-source-types';
import type { SnowballDirection } from '@/domain/snowballing/types';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import type {
  AppSettingsRepositoryPort, AuditEventRepositoryPort, ClockPort, IdentificationRepositoryPort,
  ProjectRepositoryPort, ProtocolRepositoryPort, RawHttpFetchResult, SecondSourceClientPort,
  SecondSourceRawResponseRow, SnowballRepositoryPort, VaultSessionPort,
} from '../ports';

export interface SnowballSecondSourceDeps {
  readonly clock: ClockPort;
  readonly projects: ProjectRepositoryPort;
  readonly snowball: SnowballRepositoryPort;
  readonly identification: IdentificationRepositoryPort;
  readonly auditEvents: AuditEventRepositoryPort;
  readonly appSettings: AppSettingsRepositoryPort;
  readonly secondSourceClient: SecondSourceClientPort;
  readonly vaultSession: VaultSessionPort;
}

function nextId(clock: ClockPort): string {
  return generateUlid(clock.nowMs(), clock.randomBytes(10));
}

function resolveContactEmail(
  deps: SnowballSecondSourceDeps,
  explicitEmail?: string
): string | null {
  if (explicitEmail?.trim()) return explicitEmail.trim();
  const unpaywallCfg = deps.appSettings.get<{ contactEmail?: string }>(
    'unpaywall_config'
  );
  if (unpaywallCfg?.contactEmail?.trim()) {
    return unpaywallCfg.contactEmail.trim();
  }
  const uiSettings = deps.appSettings.get<{ unpaywallEmail?: string }>(
    'ui.settings'
  );
  return uiSettings?.unpaywallEmail?.trim() || null;
}

function needsCrossrefFallback(meta: Partial<SecondSourceMetadata> | undefined): boolean {
  if (!meta) return true;
  return Boolean(
    !meta.title ||
      !meta.authors ||
      meta.year === null ||
      meta.year === undefined ||
      !meta.venue ||
      !meta.abstract
  );
}

export async function fetchSecondSourceCitations(
  deps: SnowballSecondSourceDeps & { readonly protocols?: ProtocolRepositoryPort },
  projectId: string,
  input?: {
    readonly seedRecordIds?: ReadonlyArray<string>;
    readonly contactEmail?: string;
    readonly enableProtocol8Filter?: boolean;
    readonly sources?: ReadonlyArray<SecondSourceName>;
  }
): Promise<Result<SecondSourceFetchPreviewDto>> {
  const project = deps.projects.findById(projectId);
  if (!project) {
    return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  }

  const allSeeds = await deps.snowball.getSeedCandidates(projectId);
  const requestedSet = input?.seedRecordIds?.length
    ? new Set(input.seedRecordIds)
    : null;
  const scopedSeeds = requestedSet
    ? allSeeds.filter((s) => requestedSet.has(s.recordId))
    : allSeeds;

  const seedsWithDoi = scopedSeeds
    .map((s) => ({
      recordId: s.recordId,
      title: s.title,
      doi: normalizeDoi(s.doi),
    }))
    .filter(
      (s): s is { recordId: string; title: string; doi: string } =>
        Boolean(s.doi)
    );
  const seedsSkippedNoDoiCount = scopedSeeds.length - seedsWithDoi.length;

  if (seedsWithDoi.length === 0) {
    return err(
      'VALIDATION_ERROR',
      'No confirmed Stage 2 seed studies with a DOI found.'
    );
  }

  const secrets = deps.vaultSession?.isUnlocked()
    ? deps.vaultSession.getUnlockedSecrets()
    : null;
  const ocToken = secrets?.OPENCITATIONS_TOKEN?.trim() || null;
  const s2Key = secrets?.SEMANTIC_SCHOLAR_API_KEY?.trim() || null;
  const contactEmail = resolveContactEmail(deps, input?.contactEmail);

  const nowIso = deps.clock.nowIso();
  const fetchDate = nowIso.slice(0, 10);
  const fetchRunId = nextId(deps.clock);
  const enabledSources = new Set<SecondSourceName>(
    input?.sources && input.sources.length > 0 ? input.sources : ['OPENCITATIONS', 'SEMANTIC_SCHOLAR', 'OPENALEX']
  );
  const rawResponses: SecondSourceRawResponseRow[] = [];
  const rawEdges: SecondSourceRawEdge[] = [];
  const s2MetadataByDoi = new Map<string, Partial<SecondSourceMetadata>>();
  const openAlexMetadataByDoi = new Map<string, Partial<SecondSourceMetadata>>();
  const crossrefMetadataByDoi = new Map<string, Partial<SecondSourceMetadata>>();
  const seedErrorsBySeedId = new Map<string, string[]>();
  const doiToSeedId = new Map<string, string>();

  const recordRaw = (res: RawHttpFetchResult, seedRecordId: string | null, seedDoi: string | null) => {
    rawResponses.push({
      id: nextId(deps.clock), seedRecordId, seedDoi, source: res.source, direction: res.direction,
      requestUrl: res.requestUrl, httpStatus: res.httpStatus, rawBodyJson: res.rawBodyJson, fetchDate, createdAt: deps.clock.nowIso(),
    });
    if (res.error && seedRecordId) {
      const list = seedErrorsBySeedId.get(seedRecordId) ?? [];
      list.push(res.error);
      seedErrorsBySeedId.set(seedRecordId, list);
    }
  };

  for (const seed of seedsWithDoi) {
    for (const direction of ['BACKWARD', 'FORWARD'] as const satisfies readonly SnowballDirection[]) {
      if (enabledSources.has('OPENCITATIONS')) {
        const ocRes = await deps.secondSourceClient.fetchOpenCitationsEdges({ seedDoi: seed.doi, direction, accessToken: ocToken });
        recordRaw(ocRes, seed.recordId, seed.doi);
        if (ocRes.httpStatus >= 200 && ocRes.httpStatus < 300) {
          for (const edge of parseOpenCitationsEdges(ocRes.parsedJson, direction)) {
            if (!doiToSeedId.has(edge.doi)) doiToSeedId.set(edge.doi, seed.recordId);
            rawEdges.push({ doi: edge.doi, seedRecordId: seed.recordId, seedDoi: seed.doi, source: 'OPENCITATIONS', direction, fallbackYear: edge.year });
          }
        }
      }
      if (enabledSources.has('SEMANTIC_SCHOLAR')) {
        const s2Pages = await deps.secondSourceClient.fetchSemanticScholarEdges({ seedDoi: seed.doi, direction, apiKey: s2Key });
        for (const s2Res of s2Pages) {
          recordRaw(s2Res, seed.recordId, seed.doi);
          if (s2Res.httpStatus >= 200 && s2Res.httpStatus < 300) {
            for (const cit of parseSemanticScholarEdges(s2Res.parsedJson, direction)) {
              if (!doiToSeedId.has(cit.doi)) doiToSeedId.set(cit.doi, seed.recordId);
              rawEdges.push({ doi: cit.doi, seedRecordId: seed.recordId, seedDoi: seed.doi, source: 'SEMANTIC_SCHOLAR', direction, fallbackYear: cit.metadata.year ?? null });
              if (!s2MetadataByDoi.has(cit.doi)) s2MetadataByDoi.set(cit.doi, cit.metadata);
            }
          }
        }
      }
      if (enabledSources.has('OPENALEX') && deps.secondSourceClient.fetchOpenAlexEdges) {
        const oaPages = await deps.secondSourceClient.fetchOpenAlexEdges({ seedDoi: seed.doi, direction, contactEmail });
        for (const oaRes of oaPages) {
          recordRaw(oaRes, seed.recordId, seed.doi);
          if (oaRes.httpStatus >= 200 && oaRes.httpStatus < 300) {
            for (const cit of parseOpenAlexWorksList(oaRes.parsedJson)) {
              if (!doiToSeedId.has(cit.doi)) doiToSeedId.set(cit.doi, seed.recordId);
              rawEdges.push({ doi: cit.doi, seedRecordId: seed.recordId, seedDoi: seed.doi, source: 'OPENALEX', direction, fallbackYear: cit.metadata.year ?? null });
              if (!openAlexMetadataByDoi.has(cit.doi)) openAlexMetadataByDoi.set(cit.doi, cit.metadata);
            }
          }
        }
      }
    }
  }

  const [existingRecords, iterationStatus] = await Promise.all([
    deps.snowball.getExistingRecordsForMatching(projectId),
    deps.snowball.getIterationStatus(projectId),
  ]);
  const existingByDoi = new Map<string, (typeof existingRecords)[number]>();
  for (const r of existingRecords) {
    const d = normalizeDoi(r.doi);
    if (d && !existingByDoi.has(d)) existingByDoi.set(d, r);
  }
  const existingDoiSet = new Set(existingByDoi.keys());

  const allDiscoveredDois = Array.from(new Set(rawEdges.map((e) => e.doi))).sort();
  const realDiscoveredDois = allDiscoveredDois.filter((d) => !d.startsWith('nodoi:') && !existingDoiSet.has(d));
  for (const [doi, rec] of existingByDoi.entries()) {
    if (!s2MetadataByDoi.has(doi) && !openAlexMetadataByDoi.has(doi) && !crossrefMetadataByDoi.has(doi)) {
      crossrefMetadataByDoi.set(doi, {
        doi, title: rec.title, authors: rec.authors, year: rec.year, crossrefType: 'journal-article', language: 'en',
      });
    }
  }
  const doisNeedingS2Batch = realDiscoveredDois.filter((doi) => !s2MetadataByDoi.has(doi));
  if (doisNeedingS2Batch.length > 0 && enabledSources.has('SEMANTIC_SCHOLAR')) {
    const batchResults = await deps.secondSourceClient.fetchSemanticScholarBatchMetadata({ dois: doisNeedingS2Batch, apiKey: s2Key });
    for (const res of batchResults) {
      recordRaw(res, null, null);
      if (res.httpStatus >= 200 && res.httpStatus < 300 && Array.isArray(res.parsedJson)) {
        for (const paper of res.parsedJson) {
          const parsed = parseSemanticScholarPaper(paper);
          if (parsed?.doi) s2MetadataByDoi.set(parsed.doi, parsed);
        }
      }
    }
  }

  const doisNeedingCrossref = realDiscoveredDois.filter((doi) =>
    needsCrossrefFallback(s2MetadataByDoi.get(doi) ?? openAlexMetadataByDoi.get(doi))
  );
  for (const doi of doisNeedingCrossref) {
    const crRes = await deps.secondSourceClient.fetchCrossrefWork({ doi, contactEmail });
    recordRaw(crRes, doiToSeedId.get(doi) ?? null, doi);
    if (crRes.httpStatus >= 200 && crRes.httpStatus < 300) {
      const parsed = parseCrossrefWork(crRes.parsedJson);
      if (parsed?.doi) crossrefMetadataByDoi.set(parsed.doi, parsed);
    }
  }

  const activeProto = deps.protocols ? selectActiveProtocolVersion(deps.protocols.listByProject(projectId)) : null;
  const enableProtocol8Filter =
    input?.enableProtocol8Filter ??
    (project.domainContext === 'edge_digital_twins' ||
      ((!project.domainContext || project.domainContext === 'general') &&
        (!activeProto || isEdgeDtCodebook(activeProto.codebook as unknown as CodebookDef))));
  const preview = buildSecondSourcePreview({
    fetchRunId, fetchDate, createdAt: nowIso, seeds: seedsWithDoi, seedsSkippedNoDoiCount,
    rawEdges, s2MetadataByDoi, openAlexMetadataByDoi, crossrefMetadataByDoi, seedErrorsBySeedId,
    existingProjectRecords: existingRecords, enableProtocol8Filter,
  });

  await deps.snowball.saveSecondSourceFetchRun(projectId, {
    fetchRun: {
      id: fetchRunId,
      iterationNumber: iterationStatus.activeIteration,
      fetchDate,
      seedRecordIds: seedsWithDoi.map((s) => s.recordId),
      status: 'PREVIEWED',
      preview,
      createdAt: nowIso,
    },
    rawResponses,
  });

  deps.auditEvents.insertProjectScoped(projectId, {
    id: nextId(deps.clock),
    eventType: 'SNOWBALL_SECOND_SOURCE_FETCHED',
    entityType: 'snowball_fetch_run',
    entityId: fetchRunId,
    payloadJson: JSON.stringify({
      fetchRunId,
      fetchDate,
      seedsQueriedCount: preview.seedsQueriedCount,
      totalUniqueDois: preview.totalUniqueDois,
      newDoisCount: preview.newDoisCount,
      alreadyPresentCount: preview.alreadyPresentCount,
      filteredTotalCount: preview.filteredTotalCount,
      missingMetadataOrAbstractCount: preview.missingMetadataOrAbstractCount,
      rawResponsesCount: rawResponses.length,
    }),
    createdAt: nowIso,
  });

  return ok(preview);
}
