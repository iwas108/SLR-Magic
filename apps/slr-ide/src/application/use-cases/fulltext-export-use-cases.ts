import {
  buildPdfishQueueCsv,
  type PdfishQueueCandidate,
  type PdfishQueueCsvBuildResult,
} from '@/domain/fulltext/pdfish-csv';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import {
  computeEffectiveRetrievalState,
  type FulltextUseCaseDeps,
} from './fulltext-dto';
import { listStage1IncludedCanonicalRecords } from './fulltext-use-cases';
import { resolveStageSourceVersion } from './protocol-lineage-use-cases';

function escapeCsvField(val: string | number | null | undefined): string {
  if (val === null || val === undefined) return '';
  const s = String(val);
  if (s.includes('"') || s.includes(',') || s.includes('\n') || s.includes('\r')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function groupByRecordId<T extends { readonly recordId: string }>(
  items: readonly T[]
): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const arr = map.get(item.recordId);
    if (arr) arr.push(item);
    else map.set(item.recordId, [item]);
  }
  return map;
}

function buildStage1DecisionDateMap(
  deps: FulltextUseCaseDeps,
  projectId: string
): Map<string, string> {
  const activePv = selectActiveProtocolVersion(deps.protocols.listByProject(projectId));
  const s1SourceId = activePv
    ? resolveStageSourceVersion(deps.protocols, projectId, activePv.id, 'STAGE_1').sourceVersionId
    : null;
  const listSummary = (deps.screening.listStageResultsSummary ?? deps.screening.listStageResults).bind(deps.screening);
  const s1Results = s1SourceId
    ? listSummary(projectId, 'STAGE_1', s1SourceId)
    : [];
  const s1Human = deps.screening.listHumanDecisions(projectId, 'STAGE_1');

  const dateMap = new Map<string, string>();
  for (const r of s1Results) dateMap.set(r.recordId, r.createdAt);
  for (const h of s1Human) {
    if (h.mode === 'STANDARD') dateMap.set(h.recordId, h.createdAt);
  }
  return dateMap;
}

export function buildProjectPdfishQueueCsv(
  deps: FulltextUseCaseDeps,
  projectId: string
): PdfishQueueCsvBuildResult {
  const soughtRecords = listStage1IncludedCanonicalRecords(deps, projectId);
  if (soughtRecords.length === 0) return buildPdfishQueueCsv([]);

  const filesByRecordId = groupByRecordId(deps.fulltexts.listFiles(projectId));
  const eventsByRecordId = groupByRecordId(deps.fulltexts.listRetrievalEvents(projectId));
  const decisionByFileId = new Map(
    deps.fulltexts.listFileCheckDecisions(projectId).map((d) => [d.fileId, d])
  );
  const s1DateByRecordId = buildStage1DecisionDateMap(deps, projectId);

  const candidates: PdfishQueueCandidate[] = soughtRecords.map((rec) => {
    const recFiles = filesByRecordId.get(rec.id) ?? [];
    const latestFile = recFiles[recFiles.length - 1] ?? null;
    const st = computeEffectiveRetrievalState({
      recordId: rec.id,
      events: eventsByRecordId.get(rec.id) ?? [],
      files: recFiles,
      pages: [],
      latestFileDecision: latestFile ? (decisionByFileId.get(latestFile.id) ?? null) : null,
    });
    return {
      recordId: rec.id,
      retrievalStatus: st.status,
      doiNorm: rec.doiNorm,
      doi: rec.doi,
      title: rec.title,
      authors: rec.authors,
      year: rec.year,
      venue: rec.venue,
      stage1DecisionDate: s1DateByRecordId.get(rec.id) ?? '',
    };
  });

  return buildPdfishQueueCsv(candidates);
}

export function exportRetrievalQueueCsv(
  deps: FulltextUseCaseDeps,
  projectId: string
): string {
  return buildProjectPdfishQueueCsv(deps, projectId).csv;
}

export function exportRetrievalErrorsCsv(
  deps: FulltextUseCaseDeps,
  projectId: string
): string {
  const header = ['record_id', 'short_id', 'doi', 'host', 'http_status', 'error_message', 'attempted_at'];
  const events = deps.fulltexts.listRetrievalEvents(projectId);
  const records = deps.identification.listRecords(projectId);
  const recMap = new Map(records.map((r) => [r.id, r]));
  const errorRows: string[] = [header.join(',')];

  for (const ev of events) {
    if (ev.source === 'UNPAYWALL' && ev.detailJson) {
      try {
        const d = JSON.parse(ev.detailJson);
        if (d.outcome === 'ERROR' || d.oaStatus === 'ERROR') {
          const rec = recMap.get(ev.recordId);
          const doi = d.doi ?? rec?.doiNorm ?? rec?.doi ?? '';
          const host = d.host ?? 'api.unpaywall.org';
          const status = d.httpStatus !== undefined ? String(d.httpStatus) : '';
          const msg = d.message ?? d.reason ?? '';
          errorRows.push([
            escapeCsvField(ev.recordId), escapeCsvField(ev.recordId.slice(-8)),
            escapeCsvField(doi), escapeCsvField(host), escapeCsvField(status),
            escapeCsvField(msg), escapeCsvField(ev.createdAt),
          ].join(','));
        }
      } catch { /* ignore */ }
    }
  }
  return '\uFEFF' + errorRows.join('\r\n') + '\r\n';
}
