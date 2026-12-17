import {
  exportEvidenceQuotes,
  exportMethodsLog,
  exportScreeningLong,
  exportSearchAndImportLog,
  exportDeduplicationLog,
  exportRmnSynthesis,
  exportValidationResults,
  getPrismaFlowDiagram,
  getPrismaFlowPdf,
} from '@/application/use-cases/reporting-use-cases';
import {
  exportCodingWideCsv,
  exportCodingLongCsv,
} from '@/application/use-cases/coding-amendment-use-cases';
import { createStageDecisionsExportStream } from '@/application/use-cases/stage-decisions-export-use-cases';
import { exportVerificationPackToDisk } from '@/application/use-cases/verification-pack-use-case';
import { resolveStage4BlindLockState } from '@/application/use-cases/independent-core-blindness';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import { getDefaultContainer, type AppContainer } from '@/infra/container';
import { writeVerificationPackFiles } from '@/infra/reporting/verification-pack-writer';
import { handleAdditionalReportExport } from './reporting-additional-export-handlers';
import { reportingExportQuerySchema } from './reporting-schemas';

export { handleGetReplicationBundle } from './reporting-bundle-zip-handler';

export async function handleGetPrismaFlow(
  projectId: string,
  _request?: Request
): Promise<Response> {
  const url = _request ? new URL(_request.url) : null;
  const protocolVersionId = url?.searchParams.get('protocolVersionId') ?? undefined;
  const container = await getDefaultContainer();
  const res = getPrismaFlowDiagram(container, projectId, protocolVersionId);
  if (!res.ok) {
    const status = res.code === 'NOT_FOUND' ? 404 : 400;
    return Response.json({ error: res.error }, { status });
  }

  return Response.json(res.value);
}

export async function handleGetPrismaSvg(
  projectId: string,
  _request?: Request,
  containerOverride?: AppContainer
): Promise<Response> {
  const url = _request ? new URL(_request.url) : null;
  const protocolVersionId = url?.searchParams.get('protocolVersionId') ?? undefined;
  const container = containerOverride ?? (await getDefaultContainer());
  const res = getPrismaFlowDiagram(container, projectId, protocolVersionId);
  if (!res.ok) {
    const status = res.code === 'NOT_FOUND' ? 404 : 400;
    return Response.json({ error: res.error }, { status });
  }

  return new Response(res.value.svg, {
    status: 200,
    headers: {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Content-Disposition': 'attachment; filename="prisma_2020_flow.svg"',
    },
  });
}

export async function handleGetPrismaPdf(
  projectId: string,
  _request?: Request,
  containerOverride?: AppContainer
): Promise<Response> {
  const url = _request ? new URL(_request.url) : null;
  const protocolVersionId = url?.searchParams.get('protocolVersionId') ?? undefined;
  const container = containerOverride ?? (await getDefaultContainer());
  const res = await getPrismaFlowPdf(container, projectId, protocolVersionId);
  if (!res.ok) {
    const status = res.code === 'NOT_FOUND' ? 404 : 400;
    return Response.json({ error: res.error }, { status });
  }

  return new Response(Buffer.from(res.value.pdfBytes), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'attachment; filename="prisma_2020_flow.pdf"',
    },
  });
}

function createStreamResponse(stream: ReadableStream<Uint8Array>, fileName: string): Response {
  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${fileName}"`,
    },
  });
}

function createCsvResponse(csv: string, fileName: string, extraHeaders?: Readonly<Record<string, string>>): Response {
  return new Response(csv, {
    status: 200,
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${fileName}"`, ...extraHeaders },
  });
}

function streamStageCsv(params: {
  readonly container: AppContainer;
  readonly projectId: string;
  readonly stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3';
  readonly requestedPvId?: string;
  readonly excludeLowQuality?: boolean;
  readonly suffix: string;
}): Response {
  const project = params.container.projects.findById(params.projectId);
  if (!project) return Response.json({ error: 'Project not found' }, { status: 404 });
  const activeProtocol = selectActiveProtocolVersion(
    params.container.protocols.listByProject(params.projectId),
    params.requestedPvId
  );
  const pvId = activeProtocol?.id ?? '';
  const semver = activeProtocol?.semver ?? '1.0.0';
  const stream = createStageDecisionsExportStream(params.container, params.projectId, params.stage, pvId, {
    filter: 'ALL_SCREENED',
    excludeLowQuality: params.excludeLowQuality,
  });
  const slug = project.name.toLowerCase().replace(/[^a-z0-9_-]+/g, '_').slice(0, 30);
  const timestamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  return createStreamResponse(stream, `${slug}_${params.suffix}_v${semver}${params.excludeLowQuality ? '_no_low' : ''}_${timestamp}.csv`);
}

export async function handleExportReport(
  projectId: string,
  request: Request,
  containerOverride?: AppContainer
): Promise<Response> {
  const container = containerOverride ?? (await getDefaultContainer());
  const url = new URL(request.url);
  const typeParam = url.searchParams.get('type') ?? 'screening_long';
  const parseResult = reportingExportQuerySchema.safeParse({ type: typeParam });

  if (!parseResult.success) {
    return Response.json(
      { error: 'Invalid export type', details: parseResult.error.issues },
      { status: 400 }
    );
  }

  const exportType = parseResult.data.type;
  const requestedPvId = url.searchParams.get('protocolVersionId') ?? undefined;
  const sampleId = url.searchParams.get('sampleId') ?? undefined;
  const blindLockedCount =
    exportType === 'evidence_quotes' || exportType === 'rmn_synthesis' || exportType === 'coding_wide' ||
    exportType === 'coding_long' || exportType === 'evidence_supplement' || exportType === 'included_studies' ||
    exportType === 'independent_core_agreement' || exportType === 'independent_core_summary'
      ? resolveStage4BlindLockState(container, projectId).lockedRecordIds.size
      : 0;
  const blindHeader = blindLockedCount > 0 ? { 'X-SLR-Blind-Locked-Excluded': String(blindLockedCount) } : undefined;
  if (exportType === 'stage1_decisions') {
    return streamStageCsv({ container, projectId, stage: 'STAGE_1', requestedPvId, suffix: 'stage1_all' });
  }
  if (exportType === 'stage2_decisions') {
    return streamStageCsv({ container, projectId, stage: 'STAGE_2', requestedPvId, suffix: 'stage2_all' });
  }
  if (exportType === 'quality_appraisal' || exportType === 'stage3_decisions') {
    const excludeLowQuality = url.searchParams.get('excludeLowQuality') === 'true';
    return streamStageCsv({ container, projectId, stage: 'STAGE_3', requestedPvId, excludeLowQuality, suffix: 'quality_appraisal' });
  }

  if (exportType === 'screening_long') {
    const res = exportScreeningLong(container, projectId, requestedPvId);
    if (!res.ok) return Response.json({ error: res.error }, { status: res.code === 'NOT_FOUND' ? 404 : 400 });
    return createCsvResponse(res.value.csv, res.value.fileName);
  }

  if (exportType === 'evidence_quotes') {
    const res = exportEvidenceQuotes(container, projectId, requestedPvId);
    if (!res.ok) return Response.json({ error: res.error }, { status: res.code === 'NOT_FOUND' ? 404 : 400 });
    return createCsvResponse(res.value.csv, res.value.fileName, blindHeader);
  }

  if (exportType === 'search_and_import_log') {
    const res = exportSearchAndImportLog(container, projectId);
    if (!res.ok) return Response.json({ error: res.error }, { status: res.code === 'NOT_FOUND' ? 404 : 400 });
    return createCsvResponse(res.value.csv, res.value.fileName);
  }

  if (exportType === 'deduplication_log') {
    const res = exportDeduplicationLog(container, projectId);
    if (!res.ok) return Response.json({ error: res.error }, { status: res.code === 'NOT_FOUND' ? 404 : 400 });
    return createCsvResponse(res.value.csv, res.value.fileName);
  }

  if (exportType === 'rmn_synthesis') {
    const res = exportRmnSynthesis(container, projectId, requestedPvId);
    if (!res.ok) return Response.json({ error: res.error }, { status: res.code === 'NOT_FOUND' ? 404 : 400 });
    return createCsvResponse(res.value.csv, res.value.fileName, blindHeader);
  }

  if (exportType === 'validation_results') {
    const res = exportValidationResults(container, projectId);
    if (!res.ok) return Response.json({ error: res.error }, { status: res.code === 'NOT_FOUND' ? 404 : 400 });
    return createCsvResponse(res.value.csv, res.value.fileName);
  }

  if (exportType === 'coding_wide') {
    const csvContent = exportCodingWideCsv(container, projectId, requestedPvId);
    return createCsvResponse(csvContent, 'coding_wide.csv', blindHeader);
  }

  if (exportType === 'coding_long') {
    const csvContent = exportCodingLongCsv(container, projectId, requestedPvId);
    return createCsvResponse(csvContent, 'coding_long.csv', blindHeader);
  }

  const additionalRes = handleAdditionalReportExport({
    container,
    projectId,
    exportType,
    protocolVersionId: requestedPvId,
    sampleId,
    blindHeader,
  });
  if (additionalRes) return additionalRes;

  // methods_log
  const res = exportMethodsLog(container, projectId);
  if (!res.ok) {
    const status = res.code === 'NOT_FOUND' ? 404 : 400;
    return Response.json({ error: res.error }, { status });
  }
  return new Response(res.value.json, {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="${res.value.fileName}"`,
    },
  });
}

export async function handleExportVerificationPack(
  projectId: string,
  request: Request,
  options?: { readonly containerOverride?: AppContainer; readonly exportsRootDir?: string }
): Promise<Response> {
  const url = new URL(request.url, 'http://127.0.0.1');
  const protocolVersionId = url.searchParams.get('protocolVersionId') ?? undefined;
  let since = url.searchParams.get('since') ?? undefined;
  if (!since && request.headers.get('content-type')?.includes('application/json')) {
    try {
      const body = (await request.json()) as { since?: unknown };
      if (typeof body?.since === 'string') since = body.since;
    } catch {
      // Ignore empty or malformed JSON body when since is omitted
    }
  }
  const container = options?.containerOverride ?? (await getDefaultContainer());
  const res = exportVerificationPackToDisk(container, projectId, writeVerificationPackFiles, {
    protocolVersionId,
    exportsRootDir: options?.exportsRootDir,
    since,
  });
  if (!res.ok) {
    const status = res.code === 'NOT_FOUND' ? 404 : 400;
    return Response.json({ error: res.error }, { status });
  }
  return Response.json(res.value, { status: 200 });
}
