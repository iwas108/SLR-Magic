import {
  serializeRecordDossierJson,
  serializeRecordDossierMarkdown,
} from '@/domain/journey/dossier-export';
import {
  serializeJourneyFilteredJson,
  serializeJourneyProtocolDiffCsv,
  serializeJourneyRecordsCsv,
  serializeJourneySourceRowsCsv,
} from '@/domain/journey/journey-export';
import { computeJourneyProtocolDiff, type JourneyProtocolDiffResult } from '@/domain/journey/protocol-diff';
import type { JourneyArm, JourneyRecordRowDto } from '@/domain/journey/types';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import { err, ok, type Result } from '@/domain/shared/result';
import {
  buildAllJourneyRows,
  getRecordJourneyDetail,
  type JourneyRecordsFilter,
  type RecordJourneyUseCaseDeps,
} from './record-journey-use-case';

export function filterJourneyRows(
  rows: readonly JourneyRecordRowDto[],
  filters: JourneyRecordsFilter,
  searchHaystacks?: readonly string[]
): JourneyRecordRowDto[] {
  const scope = filters.scope ?? 'canonical';
  const q = filters.q?.trim().toLowerCase() ?? '';
  const out: JourneyRecordRowDto[] = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]!;
    if (scope === 'canonical' && r.canonicalIntoId !== null && filters.bucket !== 'post_import_merged') continue;
    if (filters.arm && filters.arm !== 'ALL' && r.arm !== filters.arm) continue;
    if (filters.bucket && filters.bucket !== 'ALL' && !r.buckets.includes(filters.bucket)) continue;
    if (filters.sourceDb && filters.sourceDb !== 'ALL' && r.sourceDb !== filters.sourceDb) continue;
    if (filters.exclusionCode && filters.exclusionCode !== 'ALL' && r.primaryReason !== filters.exclusionCode) continue;
    if (filters.actor && filters.actor !== 'ALL' && r.decisionActor !== filters.actor) continue;
    if (filters.qaBand && filters.qaBand !== 'ALL' && r.qaBand !== filters.qaBand) continue;
    if (filters.codingStatus && filters.codingStatus !== 'ALL' && r.codingStatus !== filters.codingStatus) continue;
    if (filters.tag === 'benchmark' && !r.isBenchmark) continue;
    if (q) {
      const hay = searchHaystacks?.[i] ?? `${r.recordId} ${r.shortId} ${r.title} ${r.authors} ${r.doi ?? ''}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }
    out.push(r);
  }
  return out;
}

export function getJourneyProtocolDiff(
  deps: RecordJourneyUseCaseDeps,
  projectId: string,
  options: {
    readonly baseProtocolVersionId?: string;
    readonly compareProtocolVersionId?: string;
    readonly arm?: JourneyArm;
  }
): Result<JourneyProtocolDiffResult> {
  const project = deps.projects.findById(projectId);
  if (!project) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);

  const protocols = deps.protocols.listByProject(projectId);
  const basePv = selectActiveProtocolVersion(protocols, options.baseProtocolVersionId);
  const comparePv = options.compareProtocolVersionId
    ? protocols.find((p) => p.id === options.compareProtocolVersionId) ?? null
    : null;
  if (!basePv || !comparePv) {
    return err('VALIDATION_ERROR', 'Two valid protocol versions are required for protocol comparison.');
  }

  const armFilter = options.arm && options.arm !== 'ALL' ? options.arm : null;
  const baseRows = buildAllJourneyRows(deps, projectId, basePv.id).rows.filter(
    (r) => !armFilter || r.arm === armFilter
  );
  const compareRows = buildAllJourneyRows(deps, projectId, comparePv.id).rows.filter(
    (r) => !armFilter || r.arm === armFilter
  );

  return ok(
    computeJourneyProtocolDiff(baseRows, compareRows, {
      baseProtocolLabel: `v${basePv.semver}`,
      compareProtocolLabel: `v${comparePv.semver}`,
    })
  );
}

export function exportJourneyFiltered(
  deps: RecordJourneyUseCaseDeps,
  projectId: string,
  options: {
    readonly scope: 'canonical' | 'all_with_dupes' | 'sources';
    readonly filters: JourneyRecordsFilter;
    readonly sourceStatus?: string;
    readonly batchId?: string;
    readonly format: 'csv' | 'json';
  }
): Result<{ readonly body: string; readonly contentType: string; readonly fileName: string }> {
  const project = deps.projects.findById(projectId);
  if (!project) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);

  const ext = options.format === 'json' ? 'json' : 'csv';
  const contentType = options.format === 'json' ? 'application/json; charset=utf-8' : 'text/csv; charset=utf-8';

  if (options.scope === 'sources') {
    const page = deps.journey.listJourneySourceRows(projectId, {
      status: options.sourceStatus,
      arm: options.filters.arm,
      batchId: options.batchId,
      query: options.filters.q,
      page: 1,
      pageSize: 100000,
    });
    const body =
      options.format === 'json'
        ? serializeJourneyFilteredJson(
            {
              scope: 'sources',
              arm: options.filters.arm ?? 'ALL',
              bucket: options.filters.bucket ?? 'ALL',
              total: page.items.length,
            },
            page.items
          )
        : serializeJourneySourceRowsCsv(page.items);
    return ok({ body, contentType, fileName: `record-journey-sources.${ext}` });
  }

  const { rows } = buildAllJourneyRows(deps, projectId, options.filters.protocolVersionId);
  const filtered = filterJourneyRows(rows, { ...options.filters, scope: options.scope });
  const body =
    options.format === 'json'
      ? serializeJourneyFilteredJson(
          {
            scope: options.scope,
            arm: options.filters.arm ?? 'ALL',
            bucket: options.filters.bucket ?? 'ALL',
            total: filtered.length,
          },
          filtered
        )
      : serializeJourneyRecordsCsv(filtered);
  return ok({ body, contentType, fileName: `record-journey-${options.scope}.${ext}` });
}

export function exportJourneyProtocolDiffCsv(
  deps: RecordJourneyUseCaseDeps,
  projectId: string,
  options: {
    readonly baseProtocolVersionId?: string;
    readonly compareProtocolVersionId?: string;
    readonly arm?: JourneyArm;
  }
): Result<{ readonly body: string; readonly contentType: string; readonly fileName: string }> {
  const diffRes = getJourneyProtocolDiff(deps, projectId, options);
  if (!diffRes.ok) return diffRes;
  return ok({
    body: serializeJourneyProtocolDiffCsv(diffRes.value),
    contentType: 'text/csv; charset=utf-8',
    fileName: 'record-journey-protocol-diff.csv',
  });
}

export function exportRecordDossier(
  deps: RecordJourneyUseCaseDeps,
  projectId: string,
  options: {
    readonly recordId: string;
    readonly protocolVersionId?: string;
    readonly format: 'json' | 'md';
  }
): Result<{ readonly body: string; readonly contentType: string; readonly fileName: string }> {
  const detRes = getRecordJourneyDetail(deps, projectId, {
    recordId: options.recordId,
    protocolVersionId: options.protocolVersionId,
  });
  if (!detRes.ok) return detRes;
  const isMd = options.format === 'md';
  return ok({
    body: isMd ? serializeRecordDossierMarkdown(detRes.value) : serializeRecordDossierJson(detRes.value),
    contentType: isMd ? 'text/markdown; charset=utf-8' : 'application/json; charset=utf-8',
    fileName: `record-dossier-${detRes.value.shortId}.${isMd ? 'md' : 'json'}`,
  });
}
