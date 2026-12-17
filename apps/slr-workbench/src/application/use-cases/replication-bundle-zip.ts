import { generateCodingLongCsv, generateCodingWideCsv, generateEvidenceSupplementCsv } from '@/domain/coding/exports';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import {
  generateFulltextExclusionsCsv, generateIncludedStudiesCsv, generatePrismaCountsCsv, generatePrismaCountsJson, generateRetrievalLogCsv,
} from '@/domain/reporting/additional-exports';
import type { BundleProgressEvent } from '@/domain/reporting/bundle-progress';
import { computePrisma2020Flow } from '@/domain/reporting/prisma-flow';
import { buildMethodsLogPrismaSummary } from '@/domain/reporting/prisma-not-retrieved';
import { renderPrisma2020Svg } from '@/domain/reporting/prisma-svg';
import { buildProtocolFilesPackage } from '@/domain/reporting/protocol-files-export';
import {
  buildReplicationManifest, buildReplicationManifestCounts, generateEvidenceQuotesCsv, generateMethodsLogJson, generateScreeningLongCsv,
} from '@/domain/reporting/replication-bundle';
import { generateReplicationBundleReadme } from '@/domain/reporting/replication-bundle-readme';
import {
  generateDeduplicationLogCsv, generateRmnSynthesisCsv, generateSearchAndImportLogCsv, generateValidationResultsCsv,
} from '@/domain/reporting/synthesis-exports';
import type { ReplicationManifest } from '@/domain/reporting/types';
import { VALIDATION_RESULTS_CSV_HEADER } from '@/domain/reporting/validation-results-export';
import { err, ok, type Result } from '@/domain/shared/result';
import type { CodingAmendmentDeps } from './coding-amendment-use-cases';
import { loadCodingOfRecordDataset } from './coding-record-dataset';
import { resolveStage4BlindLockState, type BlindLockDeps } from './independent-core-blindness';
import { buildIndependentCoreMethodsLogAudit } from './independent-core-pool-use-case';
import { resolveStageSourceVersion } from './protocol-lineage-use-cases';
import { collectValidationAgreementBundleFiles, loadFallbackDocsPromptFiles, resolveOsUsername, resolveResearcherEmail } from './replication-bundle-helpers';
import { BundleAbortedError, createBundleProgressReporter, streamStageCsvIntoZipAsync, throwIfAborted } from './replication-bundle-progress-utils';
import { createZipEntryWriter } from './replication-bundle-zip-writer';
import { exportDecisionsLog, exportDecisionsLogAsRecorded } from './reporting-additional-exports-use-cases';
import type { ReportingUseCaseDeps } from './reporting-use-cases';
import type { ValidationUseCaseDeps } from './validation-dto';
import { getValidationWorkbench } from './validation-use-cases';

const CHUNK_ROWS = 500;

export interface ReplicationBundleZipOptions {
  readonly protocolVersionId?: string;
  readonly researcherEmailOverride?: string;
  readonly osUsernameOverride?: string;
  readonly onProgress?: (event: BundleProgressEvent) => void;
  readonly onManifestReady?: (manifest: ReplicationManifest) => void;
  readonly signal?: AbortSignal;
}

async function emitChunkedCsv<T>(params: {
  writer: ReturnType<typeof createZipEntryWriter>;
  reporter: ReturnType<typeof createBundleProgressReporter>;
  signal: AbortSignal;
  stepKey: 'screening_long' | 'evidence_quotes';
  fileName: string;
  rows: readonly T[];
  render: (slice: readonly T[]) => string;
}) {
  const { writer, reporter, signal, stepKey, fileName, rows, render } = params;
  await reporter.enterStep(stepKey, fileName, null, signal);
  await writer.addTextEntryAsync(fileName, async (p) => {
    for (let i = 0; i < rows.length; i += CHUNK_ROWS) {
      throwIfAborted(signal);
      const chunk = render(rows.slice(i, i + CHUNK_ROWS));
      p(i === 0 ? chunk : chunk.slice(chunk.indexOf('\r\n')));
      const done = Math.min(i + CHUNK_ROWS, rows.length);
      await reporter.updateSubProgress(done / Math.max(1, rows.length), fileName, `${done.toLocaleString()} / ${rows.length.toLocaleString()} rows`, signal);
    }
    if (rows.length === 0) p(render([]));
  }, rows.length);
}

async function populateReplicationZip(params: {
  deps: ReportingUseCaseDeps;
  project: NonNullable<ReturnType<ReportingUseCaseDeps['projects']['findById']>>;
  activeProtocol: ReturnType<typeof selectActiveProtocolVersion>;
  lockedRecordIds: ReadonlySet<string>;
  lockState: ReturnType<typeof resolveStage4BlindLockState>;
  exportTimestamp: string;
  writer: ReturnType<typeof createZipEntryWriter>;
  reporter: ReturnType<typeof createBundleProgressReporter>;
  signal: AbortSignal;
  onManifestReady?: (manifest: ReplicationManifest) => void;
}) {
  const { deps, project, activeProtocol, lockedRecordIds, lockState, exportTimestamp, writer, reporter, signal, onManifestReady } = params;
  const projectId = project.id;

  await reporter.enterStep('prisma_diagram', 'prisma_2020_flow.pdf', null, signal);
  const snapshot = deps.reporting.createExportSnapshot?.(projectId, activeProtocol?.id);
  const flowInput = deps.reporting.getPrismaFlowData(projectId, activeProtocol?.id, lockedRecordIds, snapshot);
  const metrics = computePrisma2020Flow({ ...flowInput, projectName: project.name });
  const svg = renderPrisma2020Svg(metrics);
  const pdfBytes = await deps.renderPrismaSvgToPdf!(svg);
  throwIfAborted(signal);
  writer.addTextEntry('prisma_2020_flow.svg', (p) => p(svg));
  writer.addBinaryEntry('prisma_2020_flow.pdf', pdfBytes);
  writer.addTextEntry('prisma_counts.csv', (p) => p(generatePrismaCountsCsv(metrics)));
  writer.addTextEntry('prisma_counts.json', (p) => p(generatePrismaCountsJson(metrics)));

  await reporter.enterStep('search_dedup', 'search_and_import_log.csv', null, signal);
  writer.addTextEntry('search_and_import_log.csv', (p) => p(generateSearchAndImportLogCsv(deps.reporting.getSearchAndImportLogData(projectId, snapshot))));
  writer.addTextEntry('deduplication_log.csv', (p) => p(generateDeduplicationLogCsv(deps.reporting.getDeduplicationLogData(projectId))));

  if (activeProtocol?.id) {
    const sSources = {
      s1: resolveStageSourceVersion(deps.protocols, projectId, activeProtocol.id, 'STAGE_1').sourceVersionId,
      s2: resolveStageSourceVersion(deps.protocols, projectId, activeProtocol.id, 'STAGE_2').sourceVersionId,
      s3: resolveStageSourceVersion(deps.protocols, projectId, activeProtocol.id, 'STAGE_3').sourceVersionId,
    };
    const stageSpecs = [
      { key: 'stage1_csv', file: 'stage1_decisions.csv', stage: 'STAGE_1' },
      { key: 'stage2_csv', file: 'stage2_decisions.csv', stage: 'STAGE_2' },
      { key: 'stage3_csv', file: 'quality_appraisal.csv', stage: 'STAGE_3' },
    ] as const;
    for (const spec of stageSpecs) {
      await reporter.enterStep(spec.key, spec.file, null, signal);
      await writer.addTextEntryAsync(spec.file, (p) => streamStageCsvIntoZipAsync({
        deps, projectId, stage: spec.stage, pvId: activeProtocol.id, sSources, pushChunk: p, signal,
        onBatchProgress: (rows) => reporter.updateSubProgress(Math.min(0.95, rows / Math.max(rows + CHUNK_ROWS, 1)), spec.file, `${rows.toLocaleString()} rows`, signal),
      }));
    }
  }

  const screeningRows = deps.reporting.getScreeningLongData(projectId, activeProtocol?.id, snapshot);
  await emitChunkedCsv({ writer, reporter, signal, stepKey: 'screening_long', fileName: 'screening_long.csv', rows: screeningRows, render: generateScreeningLongCsv });

  const quotes = deps.reporting.getEvidenceQuotesData(projectId, lockedRecordIds, activeProtocol?.id ?? null);
  await emitChunkedCsv({ writer, reporter, signal, stepKey: 'evidence_quotes', fileName: 'evidence_quotes.csv', rows: quotes, render: generateEvidenceQuotesCsv });

  await reporter.enterStep('rmn_validation', 'rmn_synthesis.csv', null, signal);
  writer.addTextEntry('rmn_synthesis.csv', (p) => p(generateRmnSynthesisCsv(deps.reporting.getRmnSynthesisData(projectId, lockedRecordIds, activeProtocol?.id, snapshot))));
  let validationCsv = `${VALIDATION_RESULTS_CSV_HEADER}\r\n`;
  const valDeps = deps as unknown as ValidationUseCaseDeps;
  if (valDeps.validation && valDeps.identification && valDeps.screening) {
    const valResult = getValidationWorkbench(valDeps, projectId);
    if (valResult.ok) validationCsv = generateValidationResultsCsv(valResult.value);
  }
  writer.addTextEntry('validation_results.csv', (p) => p(validationCsv));

  await reporter.enterStep('coding_exports', 'coding_wide.csv', null, signal);
  const codingDeps = deps as unknown as CodingAmendmentDeps;
  let codingWide = 'Study_ID,Record_ID\r\n', codingLong = 'Study_ID,Record_ID,Field_ID,Value,Confidence,Evidence_Quote\r\n', evSupp = 'paper_id,bibtex_key,field_id,code,quote,location,quote_verified\r\n';
  if (codingDeps.coding) {
    try {
      const ds = loadCodingOfRecordDataset(codingDeps, projectId, activeProtocol?.id);
      codingWide = generateCodingWideCsv(ds.exportRecords, ds.codebook);
      codingLong = generateCodingLongCsv(ds.exportRecords, ds.codebook);
      evSupp = generateEvidenceSupplementCsv(ds.exportRecords);
    } catch { /* empty */ }
  }
  writer.addTextEntry('coding_wide.csv', (p) => p(codingWide));
  writer.addTextEntry('coding_long.csv', (p) => p(codingLong));
  writer.addTextEntry('evidence_supplement.csv', (p) => p(evSupp));

  await reporter.enterStep('study_logs', 'included_studies.csv', null, signal);
  writer.addTextEntry('included_studies.csv', (p) => p(generateIncludedStudiesCsv(deps.reporting.getIncludedStudiesData?.(projectId, activeProtocol?.id, lockedRecordIds, snapshot) ?? [])));
  writer.addTextEntry('fulltext_exclusions.csv', (p) => p(generateFulltextExclusionsCsv(deps.reporting.getFulltextExclusionsData?.(projectId, activeProtocol?.id, snapshot) ?? [])));
  writer.addTextEntry('retrieval_log.csv', (p) => p(generateRetrievalLogCsv(deps.reporting.getRetrievalLogData?.(projectId, activeProtocol?.id, snapshot) ?? [])));
  const decRes = exportDecisionsLog(deps, projectId);
  if (decRes.ok) writer.addTextEntry('decisions_log.md', (p) => p(decRes.value.markdown));
  const decRecordedRes = exportDecisionsLogAsRecorded(deps, projectId);
  if (decRecordedRes.ok) writer.addTextEntry('decisions_log_as_recorded.md', (p) => p(decRecordedRes.value.markdown));

  await reporter.enterStep('validation_agreements', 'stage4_pilot_agreement.csv', null, signal);
  for (const vf of collectValidationAgreementBundleFiles(deps, projectId)) writer.addTextEntry(vf.path, (p) => p(vf.content));

  await reporter.enterStep('methods_protocol', 'methods_log.json', null, signal);
  const coreAudit = buildIndependentCoreMethodsLogAudit(deps as BlindLockDeps, projectId, lockState);
  const methodsLogJson = generateMethodsLogJson(
    deps.reporting.getMethodsLogData(projectId), deps.reporting.getTechnicalErrorRemediationAudit?.(projectId),
    deps.reporting.getPdfOptimizationMethodsLog?.(projectId), coreAudit, buildMethodsLogPrismaSummary(metrics),
  );
  writer.addTextEntry('methods_log.json', (p) => p(methodsLogJson));
  if (activeProtocol) {
    writer.addTextEntry(`protocol_v${activeProtocol.semver}.json`, (p) => p(JSON.stringify(activeProtocol, null, 2)));
    for (const pf of buildProtocolFilesPackage(activeProtocol)) writer.addTextEntry(pf.path, (p) => p(pf.content));
  } else {
    for (const pf of loadFallbackDocsPromptFiles()) writer.addTextEntry(pf.path, (p) => p(pf.content));
  }

  await reporter.enterStep('finalize_archive', 'replication_manifest.json', null, signal);
  const blindLock = { active: lockedRecordIds.size > 0, withheldRecordCount: lockedRecordIds.size };
  writer.addTextEntry('README.md', (p) => p(generateReplicationBundleReadme({
    projectName: project.name, projectId: project.id, exportTimestamp,
    protocolVersion: activeProtocol?.semver ?? 'v1.0.0', protocolSha256: activeProtocol?.contentSha256 ?? 'unfrozen',
    stageProtocolVersions: metrics.stageSources, blindLock,
    filePaths: ['README.md', ...writer.manifestEntries.map((m) => m.path), 'replication_manifest.json'],
  })));
  const manifest = buildReplicationManifest({
    archiveFormat: 'zip', projectId: project.id, projectName: project.name, exportTimestamp,
    protocolVersion: activeProtocol?.semver ?? 'v1.0.0', protocolSha256: activeProtocol?.contentSha256 ?? 'unfrozen',
    stageProtocolVersions: metrics.stageSources, blindLock, counts: buildReplicationManifestCounts(metrics, screeningRows.length),
    fileContents: writer.manifestEntries.map((m) => ({
      path: m.path, content: '', sha256Override: m.sha256, sizeBytesOverride: m.sizeBytes, count: m.count, unit: m.unit,
    })),
  });
  writer.addTextEntry('replication_manifest.json', (p) => p(JSON.stringify(manifest, null, 2)));
  onManifestReady?.(manifest);
  writer.end();
  reporter.markDone('replication_manifest.json');
}

export async function createReplicationBundleZipStream(
  deps: ReportingUseCaseDeps,
  projectId: string,
  options?: ReplicationBundleZipOptions,
): Promise<Result<{ readonly stream: ReadableStream<Uint8Array>; readonly fileName: string; readonly blindLockedCount: number }>> {
  const project = deps.projects.findById(projectId);
  if (!project) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  if (!deps.renderPrismaSvgToPdf) return err('VALIDATION_ERROR', 'PRISMA PDF renderer is not configured.');

  const activeProtocol = selectActiveProtocolVersion(deps.protocols.listByProject(projectId), options?.protocolVersionId);
  const lockState = resolveStage4BlindLockState(deps as BlindLockDeps, projectId);
  const lockedRecordIds = lockState.lockedRecordIds;
  const researcherEmail = options?.researcherEmailOverride ?? resolveResearcherEmail(deps);
  const osUsername = options?.osUsernameOverride ?? resolveOsUsername();
  const exportTimestamp = deps.clock.nowIso();
  const fileName = `slr_replication_bundle_${exportTimestamp.slice(0, 10)}.zip`;
  const buildAbort = new AbortController();
  const onExternalAbort = () => buildAbort.abort();
  if (options?.signal) {
    if (options.signal.aborted) buildAbort.abort();
    else options.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const reporter = createBundleProgressReporter('zip', options?.onProgress);
      const writer = createZipEntryWriter({
        controller, researcherEmail, osUsername,
        onFileAdded: () => reporter.incrementFilesCompleted(),
        onBytesEmitted: (total) => reporter.setBytesCompressed(total),
      });
      try {
        await populateReplicationZip({
          deps, project, activeProtocol, lockedRecordIds, lockState, exportTimestamp,
          writer, reporter, signal: buildAbort.signal, onManifestReady: options?.onManifestReady,
        });
      } catch (e) {
        if (e instanceof BundleAbortedError || buildAbort.signal.aborted) reporter.markCancelled();
        else reporter.markError(e instanceof Error ? e.message : String(e));
        try { controller.error(e); } catch { /* stream already closed */ }
      } finally {
        options?.signal?.removeEventListener('abort', onExternalAbort);
      }
    },
    cancel() { buildAbort.abort(); },
  });

  return ok({ stream, fileName, blindLockedCount: lockedRecordIds.size });
}
