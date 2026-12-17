import { normalizeDoi } from '@/domain/identification/normalizer';
import { buildSecondSourcePreview } from '@/domain/snowballing/second-source-engine';
import {
  parseCrossrefWork,
  parseOpenCitationsEdges,
  parseSemanticScholarEdges,
  parseSemanticScholarPaper,
} from '@/domain/snowballing/second-source-parsers';
import type {
  SecondSourceFetchPreviewDto,
  SecondSourceMetadata,
  SecondSourceRawEdge,
} from '@/domain/snowballing/second-source-types';
import type { SnowballDirection } from '@/domain/snowballing/types';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import type {
  AppSettingsRepositoryPort,
  AuditEventRepositoryPort,
  ClockPort,
  IdentificationRepositoryPort,
  ProjectRepositoryPort,
  RawHttpFetchResult,
  SecondSourceClientPort,
  SecondSourceRawResponseRow,
  SnowballRepositoryPort,
  VaultSessionPort,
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
  deps: SnowballSecondSourceDeps,
  projectId: string,
  input?: {
    readonly seedRecordIds?: ReadonlyArray<string>;
    readonly contactEmail?: string;
    readonly enableProtocol8Filter?: boolean;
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
  const rawResponses: SecondSourceRawResponseRow[] = [];
  const rawEdges: SecondSourceRawEdge[] = [];
  const s2MetadataByDoi = new Map<string, Partial<SecondSourceMetadata>>();
  const crossrefMetadataByDoi = new Map<string, Partial<SecondSourceMetadata>>();
  const seedErrorsBySeedId = new Map<string, string[]>();

  const recordRaw = (
    res: RawHttpFetchResult,
    seedRecordId: string | null,
    seedDoi: string | null
  ) => {
    rawResponses.push({
      id: nextId(deps.clock),
      seedRecordId,
      seedDoi,
      source: res.source,
      direction: res.direction,
      requestUrl: res.requestUrl,
      httpStatus: res.httpStatus,
      rawBodyJson: res.rawBodyJson,
      fetchDate,
      createdAt: deps.clock.nowIso(),
    });
    if (res.error && seedRecordId) {
      const list = seedErrorsBySeedId.get(seedRecordId) ?? [];
      list.push(res.error);
      seedErrorsBySeedId.set(seedRecordId, list);
    }
  };

  for (const seed of seedsWithDoi) {
    for (const direction of ['BACKWARD', 'FORWARD'] as const satisfies readonly SnowballDirection[]) {
      const ocRes = await deps.secondSourceClient.fetchOpenCitationsEdges({
        seedDoi: seed.doi,
        direction,
        accessToken: ocToken,
      });
      recordRaw(ocRes, seed.recordId, seed.doi);
      if (ocRes.httpStatus >= 200 && ocRes.httpStatus < 300) {
        for (const edge of parseOpenCitationsEdges(ocRes.parsedJson, direction)) {
          rawEdges.push({
            doi: edge.doi,
            seedRecordId: seed.recordId,
            seedDoi: seed.doi,
            source: 'OPENCITATIONS',
            direction,
            fallbackYear: edge.year,
          });
        }
      }

      const s2Pages = await deps.secondSourceClient.fetchSemanticScholarEdges({
        seedDoi: seed.doi,
        direction,
        apiKey: s2Key,
      });
      for (const s2Res of s2Pages) {
        recordRaw(s2Res, seed.recordId, seed.doi);
        if (s2Res.httpStatus >= 200 && s2Res.httpStatus < 300) {
          for (const cit of parseSemanticScholarEdges(s2Res.parsedJson, direction)) {
            rawEdges.push({
              doi: cit.doi,
              seedRecordId: seed.recordId,
              seedDoi: seed.doi,
              source: 'SEMANTIC_SCHOLAR',
              direction,
              fallbackYear: cit.metadata.year ?? null,
            });
            if (!s2MetadataByDoi.has(cit.doi)) {
              s2MetadataByDoi.set(cit.doi, cit.metadata);
            }
          }
        }
      }
    }
  }

  const allDiscoveredDois = Array.from(new Set(rawEdges.map((e) => e.doi))).sort();
  const doisNeedingS2Batch = allDiscoveredDois.filter(
    (doi) => !s2MetadataByDoi.has(doi)
  );
  if (doisNeedingS2Batch.length > 0) {
    const batchResults =
      await deps.secondSourceClient.fetchSemanticScholarBatchMetadata({
        dois: doisNeedingS2Batch,
        apiKey: s2Key,
      });
    for (const res of batchResults) {
      recordRaw(res, null, null);
      if (res.httpStatus >= 200 && res.httpStatus < 300 && Array.isArray(res.parsedJson)) {
        for (const paper of res.parsedJson) {
          const parsed = parseSemanticScholarPaper(paper);
          if (parsed?.doi) {
            s2MetadataByDoi.set(parsed.doi, parsed);
          }
        }
      }
    }
  }

  const doisNeedingCrossref = allDiscoveredDois.filter((doi) =>
    needsCrossrefFallback(s2MetadataByDoi.get(doi))
  );
  for (const doi of doisNeedingCrossref) {
    const crRes = await deps.secondSourceClient.fetchCrossrefWork({
      doi,
      contactEmail,
    });
    recordRaw(crRes, null, doi);
    if (crRes.httpStatus >= 200 && crRes.httpStatus < 300) {
      const parsed = parseCrossrefWork(crRes.parsedJson);
      if (parsed?.doi) {
        crossrefMetadataByDoi.set(parsed.doi, parsed);
      }
    }
  }

  const [existingRecords, iterationStatus] = await Promise.all([
    deps.snowball.getExistingRecordsForMatching(projectId),
    deps.snowball.getIterationStatus(projectId),
  ]);

  const enableProtocol8Filter =
    input?.enableProtocol8Filter ??
    (project.domainContext === 'edge_digital_twins' || project.domainContext === 'general' || !project.domainContext);
  const preview = buildSecondSourcePreview({
    fetchRunId,
    fetchDate,
    createdAt: nowIso,
    seeds: seedsWithDoi,
    seedsSkippedNoDoiCount,
    rawEdges,
    s2MetadataByDoi,
    crossrefMetadataByDoi,
    seedErrorsBySeedId,
    existingProjectRecords: existingRecords,
    enableProtocol8Filter,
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
