import { exportEvidenceSupplementCsv } from '@/application/use-cases/coding-amendment-use-cases';
import { exportStage4PilotAgreementCsv } from '@/application/use-cases/coding-check-export-use-case';
import { exportIndependentCoreAgreementCsv } from '@/application/use-cases/independent-core-export-use-case';
import {
  exportDecisionsLog,
  exportFulltextExclusions,
  exportIncludedStudies,
  exportPrismaCountsCsv,
  exportPrismaCountsJson,
  exportProtocolFiles,
  exportRetrievalLog,
} from '@/application/use-cases/reporting-additional-exports-use-cases';
import { exportFairManuscriptArtifact } from '@/application/use-cases/replication-bundle-fair-files';
import type { AppContainer } from '@/infra/container';

function textDownload(content: string, contentType: string, fileName: string, extraHeaders?: Record<string, string>): Response {
  return new Response(content, {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Content-Disposition': `attachment; filename="${fileName}"`,
      ...extraHeaders,
    },
  });
}

export function handleAdditionalReportExport(params: {
  readonly container: AppContainer;
  readonly projectId: string;
  readonly exportType: string;
  readonly protocolVersionId?: string;
  readonly sampleId?: string;
  readonly blindHeader?: Record<string, string>;
}): Response | null {
  const { container, projectId, exportType, protocolVersionId, sampleId, blindHeader } = params;

  if (exportType === 'evidence_supplement') {
    const csv = exportEvidenceSupplementCsv(container, projectId, protocolVersionId);
    return textDownload(csv, 'text/csv; charset=utf-8', 'evidence_supplement.csv', blindHeader);
  }
  if (exportType === 'included_studies') {
    const res = exportIncludedStudies(container, projectId, protocolVersionId);
    if (!res.ok) return Response.json({ error: res.error }, { status: res.code === 'NOT_FOUND' ? 404 : 400 });
    return textDownload(res.value.csv, 'text/csv; charset=utf-8', res.value.fileName, blindHeader);
  }
  if (exportType === 'fulltext_exclusions') {
    const res = exportFulltextExclusions(container, projectId, protocolVersionId);
    if (!res.ok) return Response.json({ error: res.error }, { status: res.code === 'NOT_FOUND' ? 404 : 400 });
    return textDownload(res.value.csv, 'text/csv; charset=utf-8', res.value.fileName);
  }
  if (exportType === 'retrieval_log') {
    const res = exportRetrievalLog(container, projectId, protocolVersionId);
    if (!res.ok) return Response.json({ error: res.error }, { status: res.code === 'NOT_FOUND' ? 404 : 400 });
    return textDownload(res.value.csv, 'text/csv; charset=utf-8', res.value.fileName);
  }
  if (exportType === 'coding_agreement') {
    const res = exportStage4PilotAgreementCsv(container, projectId, 'detail');
    if (!res.ok) return Response.json({ error: res.error }, { status: res.code === 'NOT_FOUND' ? 404 : 400 });
    return textDownload(res.value, 'text/csv; charset=utf-8', 'stage4_pilot_agreement.csv');
  }
  if (exportType === 'independent_core_agreement' || exportType === 'independent_core_summary') {
    const kind = exportType === 'independent_core_summary' ? 'summary' : 'detail';
    const res = exportIndependentCoreAgreementCsv(container, projectId, kind, sampleId);
    if (!res.ok) return Response.json({ error: res.error }, { status: res.code === 'NOT_FOUND' ? 404 : 400 });
    const fname = kind === 'summary' ? 'd38_independent_core_summary.csv' : 'd38_independent_core_agreement.csv';
    return textDownload(res.value, 'text/csv; charset=utf-8', fname, blindHeader);
  }
  if (exportType === 'prisma_counts_csv') {
    const res = exportPrismaCountsCsv(container, projectId, protocolVersionId);
    if (!res.ok) return Response.json({ error: res.error }, { status: res.code === 'NOT_FOUND' ? 404 : 400 });
    return textDownload(res.value.csv, 'text/csv; charset=utf-8', res.value.fileName);
  }
  if (exportType === 'prisma_counts_json') {
    const res = exportPrismaCountsJson(container, projectId, protocolVersionId);
    if (!res.ok) return Response.json({ error: res.error }, { status: res.code === 'NOT_FOUND' ? 404 : 400 });
    return textDownload(res.value.json, 'application/json; charset=utf-8', res.value.fileName);
  }
  if (exportType === 'decisions_log') {
    const res = exportDecisionsLog(container, projectId);
    if (!res.ok) return Response.json({ error: res.error }, { status: res.code === 'NOT_FOUND' ? 404 : 400 });
    return textDownload(res.value.markdown, 'text/markdown; charset=utf-8', res.value.fileName);
  }
  if (exportType === 'protocol_files') {
    const res = exportProtocolFiles(container, projectId, protocolVersionId);
    if (!res.ok) return Response.json({ error: res.error }, { status: res.code === 'NOT_FOUND' ? 404 : 400 });
    return textDownload(res.value.json, 'application/json; charset=utf-8', res.value.fileName);
  }
  const fair = exportFairManuscriptArtifact(container, projectId, exportType, protocolVersionId);
  if (fair) {
    return textDownload(fair.content, fair.contentType, fair.fileName, blindHeader);
  }
  return null;
}
