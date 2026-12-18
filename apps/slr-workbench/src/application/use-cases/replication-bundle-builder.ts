import crypto from 'node:crypto';
import type { ReportingExportSnapshot } from '@/application/ports/reporting-ports';
import type { ReportingUseCaseDeps } from './reporting-use-cases';
import {
  generateCodingLongCsv, generateCodingWideCsv, generateEvidenceSupplementCsv,
} from '@/domain/coding/exports';
import {
  generateFulltextExclusionsCsv, generateIncludedStudiesCsv, generatePrismaCountsCsv,
  generatePrismaCountsJson, generateRetrievalLogCsv,
  type FulltextExclusionExportRow, type IncludedStudyExportRow,
} from '@/domain/reporting/additional-exports';
import {
  generateSearchAndImportLogCsv, generateDeduplicationLogCsv, generateRmnSynthesisCsv,
  generateValidationResultsCsv, type RmnSynthesisRow, type SearchAndImportLogRow,
} from '@/domain/reporting/synthesis-exports';
import { isEdgeDtCodebook } from '@/domain/coding/generic-consistency-dsl';
import type { CodebookDef } from '@/domain/coding/validate';
import { buildReplicationManifest, buildReplicationManifestCounts, generateEvidenceQuotesCsv, generateMethodsLogJson, generateScreeningLongCsv, type ScreeningLongRow } from '@/domain/reporting/replication-bundle';
import { VALIDATION_RESULTS_CSV_HEADER } from '@/domain/reporting/validation-results-export';
import { buildProtocolFilesPackage } from '@/domain/reporting/protocol-files-export';
import { renderPrisma2020Svg } from '@/domain/reporting/prisma-svg';
import { computePrisma2020Flow } from '@/domain/reporting/prisma-flow';
import { buildMethodsLogPrismaSummary } from '@/domain/reporting/prisma-not-retrieved';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import type { Prisma2020FlowMetrics, ReplicationManifest } from '@/domain/reporting/types';
import { createBundleChunkSecurityChecker } from '@/domain/reporting/bundle-security';
import { loadCodingOfRecordDataset } from './coding-record-dataset';
import type { CodingAmendmentDeps } from './coding-amendment-use-cases';
import {
  exportDecisionsLog,
  exportDecisionsLogAsRecorded,
} from './reporting-additional-exports-use-cases';
import {
  resolveStage4BlindLockState,
  type BlindLockDeps,
} from './independent-core-blindness';
import { buildIndependentCoreMethodsLogAudit } from './independent-core-pool-use-case';
import { getValidationWorkbench } from './validation-use-cases';
import type { ValidationUseCaseDeps } from './validation-dto';
import type { BundleProgressEvent } from '@/domain/reporting/bundle-progress';
import { err, ok, type Result } from '@/domain/shared/result';
import {
  collectValidationAgreementBundleFiles,
  resolveBundleFileCountAndUnit,
  resolveOsUsername,
  resolveResearcherEmail,
  type BundleFileEntry,
} from './replication-bundle-helpers';
import {
  BundleAbortedError,
  createBundleProgressReporter,
  throwIfAborted,
} from './replication-bundle-progress-utils';
import { generateReplicationBundleReadme } from '@/domain/reporting/replication-bundle-readme';
import { buildFairAndManuscriptBundleFiles } from './replication-bundle-fair-files';

export function assertReplicationBundleSecurity(
  bundleFiles: Readonly<Record<string, string>>,
  researcherEmail?: string | null,
  osUsername?: string | null
): void {
  const assertChunkSecurity = createBundleChunkSecurityChecker(researcherEmail, osUsername);
  for (const [filePath, content] of Object.entries(bundleFiles)) {
    assertChunkSecurity(filePath, content);
  }
}

export interface ReplicationBundlePreloadedData {
  readonly snapshot?: ReportingExportSnapshot;
  readonly metrics?: Prisma2020FlowMetrics;
  readonly svg?: string;
  readonly screeningRows?: readonly ScreeningLongRow[];
  readonly includedRows?: readonly IncludedStudyExportRow[];
  readonly ftExclRows?: readonly FulltextExclusionExportRow[];
  readonly rmnRows?: readonly RmnSynthesisRow[];
  readonly searchRows?: readonly SearchAndImportLogRow[];
  readonly dataset?: ReturnType<typeof loadCodingOfRecordDataset>;
  readonly validationWorkbench?: Extract<ReturnType<typeof getValidationWorkbench>, { ok: true }>['value'];
  readonly decisionsLogMarkdown?: string;
}

export interface ReplicationBundleArchiveOptions {
  readonly onProgress?: (event: BundleProgressEvent) => void;
  readonly signal?: AbortSignal;
  readonly includePdf?: boolean;
  readonly preloaded?: ReplicationBundlePreloadedData;
}

export async function buildReplicationBundleArchive(
  deps: ReportingUseCaseDeps,
  projectId: string,
  protocolVersionId?: string,
  options?: ReplicationBundleArchiveOptions
): Promise<
  Result<{
    readonly manifest: ReplicationManifest;
    readonly bundleFiles: Readonly<Record<string, string>>;
    readonly bundleFileEncodings: Readonly<Record<string, 'utf8' | 'base64'>>;
  }>
> {
  const project = deps.projects.findById(projectId);
  if (!project) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  const includePdf = options?.includePdf !== false;
  if (includePdf && !deps.renderPrismaSvgToPdf) {
    return err('VALIDATION_ERROR', 'PRISMA PDF renderer is not configured.');
  }

  const reporter = createBundleProgressReporter('manifest', options?.onProgress);
  const signal = options?.signal;

  try {
    const pre = options?.preloaded;
    await reporter.enterStep('prisma_diagram', 'prisma_2020_flow.pdf', null, signal);
    const allProtocols = deps.protocols.listByProject(projectId);
    const activeProtocol = selectActiveProtocolVersion(allProtocols, protocolVersionId);
    const lockState = pre?.dataset?.blindLockState ?? resolveStage4BlindLockState(deps as BlindLockDeps, projectId);
    const lockedRecordIds = lockState.lockedRecordIds;
    const snapshot = pre?.snapshot ?? deps.reporting.createExportSnapshot?.(projectId, activeProtocol?.id);
    const metrics = pre?.metrics ?? computePrisma2020Flow({
      ...deps.reporting.getPrismaFlowData(projectId, activeProtocol?.id, lockedRecordIds, snapshot),
      projectName: project.name,
    });
    const svg = pre?.svg ?? renderPrisma2020Svg(metrics);
    const pdfBytes = includePdf && deps.renderPrismaSvgToPdf ? await deps.renderPrismaSvgToPdf(svg) : null;
    throwIfAborted(signal);
    const pdfSha256 = pdfBytes ? crypto.createHash('sha256').update(pdfBytes).digest('hex') : null;
    const pdfBase64 = pdfBytes ? Buffer.from(pdfBytes).toString('base64') : null;

    await reporter.enterStep('search_dedup', 'search_and_import_log.csv', null, signal);
    const searchRows = pre?.searchRows ?? deps.reporting.getSearchAndImportLogData(projectId, snapshot);
    const searchAndImportCsv = generateSearchAndImportLogCsv(searchRows);
    const deduplicationCsv = generateDeduplicationLogCsv(deps.reporting.getDeduplicationLogData(projectId));

    await reporter.enterStep('screening_long', 'screening_long.csv', null, signal);
    const screeningRows = pre?.screeningRows ?? deps.reporting.getScreeningLongData(projectId, activeProtocol?.id, snapshot);
    const screeningCsv = generateScreeningLongCsv(screeningRows);

    await reporter.enterStep('evidence_quotes', 'evidence_quotes.csv', null, signal);
    const evidenceQuotes = deps.reporting.getEvidenceQuotesData(projectId, lockedRecordIds, activeProtocol?.id ?? null);
    const quotesCsv = generateEvidenceQuotesCsv(evidenceQuotes);

    const activeCodebookDef = activeProtocol?.codebook as unknown as CodebookDef | undefined;
    const isEdgeDt = activeCodebookDef ? isEdgeDtCodebook(activeCodebookDef) : false;
    await reporter.enterStep('rmn_validation', isEdgeDt ? 'rmn_synthesis.csv' : 'validation_results.csv', null, signal);
    const rmnRows = isEdgeDt ? (pre?.rmnRows ?? deps.reporting.getRmnSynthesisData(projectId, lockedRecordIds, activeProtocol?.id, snapshot)) : [];
    const rmnCsv = isEdgeDt ? generateRmnSynthesisCsv(rmnRows) : '';
    let validationCsv = `${VALIDATION_RESULTS_CSV_HEADER}\r\n`;
    if (pre?.validationWorkbench) {
      validationCsv = generateValidationResultsCsv(pre.validationWorkbench);
    } else {
      const valDeps = deps as unknown as ValidationUseCaseDeps;
      if (valDeps.validation && valDeps.identification && valDeps.screening) {
        const valResult = getValidationWorkbench(valDeps, projectId);
        if (valResult.ok) validationCsv = generateValidationResultsCsv(valResult.value);
      }
    }

    await reporter.enterStep('coding_exports', 'coding_wide.csv', null, signal);
    let codingCsv = 'Study_ID,Record_ID\r\n';
    let codingLongCsv = 'Study_ID,Record_ID,Field_ID,Value,Confidence,Evidence_Quote\r\n';
    let evidenceSuppCsv = 'paper_id,bibtex_key,field_id,code,quote,location,quote_verified\r\n';
    const codingDeps = deps as unknown as CodingAmendmentDeps;
    if (pre?.dataset || codingDeps.coding) {
      try {
        const codingDataset = pre?.dataset ?? loadCodingOfRecordDataset(codingDeps, projectId, activeProtocol?.id);
        codingCsv = generateCodingWideCsv(codingDataset.exportRecords, codingDataset.codebook);
        codingLongCsv = generateCodingLongCsv(codingDataset.exportRecords, codingDataset.codebook);
        evidenceSuppCsv = generateEvidenceSupplementCsv(codingDataset.exportRecords);
      } catch { /* empty */ }
    }

    await reporter.enterStep('study_logs', 'included_studies.csv', null, signal);
    const includedRows = pre?.includedRows ?? deps.reporting.getIncludedStudiesData?.(projectId, activeProtocol?.id, lockedRecordIds, snapshot) ?? [];
    const includedStudiesCsv = ok({ csv: generateIncludedStudiesCsv(includedRows) });
    const ftExclRows = pre?.ftExclRows ?? deps.reporting.getFulltextExclusionsData?.(projectId, activeProtocol?.id, snapshot) ?? [];
    const fulltextExclusionsCsv = ok({ csv: generateFulltextExclusionsCsv(ftExclRows) });
    const retrievalRows = deps.reporting.getRetrievalLogData?.(projectId, activeProtocol?.id, snapshot) ?? [];
    const retrievalLogCsv = ok({ csv: generateRetrievalLogCsv(retrievalRows) });
    const prismaCountsCsv = ok({ csv: generatePrismaCountsCsv(metrics) });
    const prismaCountsJson = ok({ json: generatePrismaCountsJson(metrics) });
    const decisionsLogMd = pre?.decisionsLogMarkdown !== undefined
      ? ok({ markdown: pre.decisionsLogMarkdown })
      : exportDecisionsLog(deps, projectId);
    const decisionsLogAsRecordedMd = exportDecisionsLogAsRecorded(deps, projectId);

    await reporter.enterStep('validation_agreements', 'stage4_pilot_agreement.csv', null, signal);
    const agreementFiles = collectValidationAgreementBundleFiles(deps, projectId);

    await reporter.enterStep('methods_protocol', 'methods_log.json', null, signal);
    const coreAudit = buildIndependentCoreMethodsLogAudit(deps as BlindLockDeps, projectId, lockState);
    const methodsLogJson = generateMethodsLogJson(
      deps.reporting.getMethodsLogData(projectId),
      deps.reporting.getTechnicalErrorRemediationAudit?.(projectId),
      deps.reporting.getPdfOptimizationMethodsLog?.(projectId),
      coreAudit,
      buildMethodsLogPrismaSummary(metrics)
    );

    const fileContents: BundleFileEntry[] = [
      { path: 'prisma_2020_flow.svg', content: svg, encoding: 'utf8' },
      ...(pdfBase64 !== null && pdfSha256 !== null && pdfBytes !== null
        ? [{ path: 'prisma_2020_flow.pdf', content: pdfBase64, encoding: 'base64' as const, sha256Override: pdfSha256, sizeBytesOverride: pdfBytes.byteLength }]
        : []),
      { path: 'search_and_import_log.csv', content: searchAndImportCsv, encoding: 'utf8' },
      { path: 'deduplication_log.csv', content: deduplicationCsv, encoding: 'utf8' },
      { path: 'screening_long.csv', content: screeningCsv, encoding: 'utf8' },
      { path: 'evidence_quotes.csv', content: quotesCsv, encoding: 'utf8' },
      ...(isEdgeDt ? [{ path: 'rmn_synthesis.csv', content: rmnCsv, encoding: 'utf8' as const }] : []),
      { path: 'validation_results.csv', content: validationCsv, encoding: 'utf8' },
      { path: 'coding_wide.csv', content: codingCsv, encoding: 'utf8' },
      { path: 'coding_long.csv', content: codingLongCsv, encoding: 'utf8' },
      { path: 'evidence_supplement.csv', content: evidenceSuppCsv, encoding: 'utf8' },
      ...(includedStudiesCsv.ok ? [{ path: 'included_studies.csv', content: includedStudiesCsv.value.csv, encoding: 'utf8' as const }] : []),
      ...(fulltextExclusionsCsv.ok ? [{ path: 'fulltext_exclusions.csv', content: fulltextExclusionsCsv.value.csv, encoding: 'utf8' as const }] : []),
      ...(retrievalLogCsv.ok ? [{ path: 'retrieval_log.csv', content: retrievalLogCsv.value.csv, encoding: 'utf8' as const }] : []),
      ...(prismaCountsCsv.ok ? [{ path: 'prisma_counts.csv', content: prismaCountsCsv.value.csv, encoding: 'utf8' as const }] : []),
      ...(prismaCountsJson.ok ? [{ path: 'prisma_counts.json', content: prismaCountsJson.value.json, encoding: 'utf8' as const }] : []),
      ...(decisionsLogMd.ok ? [{ path: 'decisions_log.md', content: decisionsLogMd.value.markdown, encoding: 'utf8' as const }] : []),
      ...(decisionsLogAsRecordedMd.ok ? [{ path: 'decisions_log_as_recorded.md', content: decisionsLogAsRecordedMd.value.markdown, encoding: 'utf8' as const }] : []),
      ...agreementFiles,
      { path: 'methods_log.json', content: methodsLogJson, encoding: 'utf8' },
    ];
    if (activeProtocol) {
      fileContents.push({ path: `protocol_v${activeProtocol.semver}.json`, content: JSON.stringify(activeProtocol, null, 2), encoding: 'utf8' });
      for (const pf of buildProtocolFilesPackage(activeProtocol)) {
        fileContents.push({ path: pf.path, content: pf.content, encoding: 'utf8' });
      }
    }

    await reporter.enterStep('finalize_archive', 'replication_manifest.json', null, signal);
    const exportTimestamp = deps.clock.nowIso();
    fileContents.push(...buildFairAndManuscriptBundleFiles({
      projectName: project.name, projectDescription: project.description, protocolSemver: activeProtocol?.semver ?? '1.0.0',
      hasFrozenProtocol: activeProtocol?.status === 'FROZEN', metrics, includedRows, codedStudiesCount: metrics.studiesCodedInStage4,
      humanVerifiedCount: includedRows.filter((r) => r.qaBand !== null).length,
      hasValidationRun: Boolean(pre?.validationWorkbench || validationCsv.length > VALIDATION_RESULTS_CSV_HEADER.length + 4),
      exportTimestamp, existingFiles: fileContents,
    }));
    const stageProtocolVersions = metrics.stageSources;
    const blindLock = { active: lockedRecordIds.size > 0, withheldRecordCount: lockedRecordIds.size };
    const readmeContent = generateReplicationBundleReadme({
      projectName: project.name,
      projectId: project.id,
      exportTimestamp,
      protocolVersion: activeProtocol?.semver ?? 'v1.0.0',
      protocolSha256: activeProtocol?.contentSha256 ?? 'unfrozen',
      stageProtocolVersions,
      blindLock,
      filePaths: [...fileContents.map((f) => f.path), 'replication_manifest.json'],
    });
    fileContents.unshift({ path: 'README.md', content: readmeContent, encoding: 'utf8' });

    const bundleFiles: Record<string, string> = {};
    const bundleFileEncodings: Record<string, 'utf8' | 'base64'> = {};
    for (const fc of fileContents) {
      bundleFiles[fc.path] = fc.content;
      bundleFileEncodings[fc.path] = fc.encoding;
    }

    const osUsername = resolveOsUsername();
    const researcherEmail = resolveResearcherEmail(deps);
    assertReplicationBundleSecurity(bundleFiles, researcherEmail, osUsername);

    const counts = buildReplicationManifestCounts(metrics, screeningRows.length);
    const manifest = buildReplicationManifest({
      archiveFormat: 'zip',
      projectId: project.id,
      projectName: project.name,
      exportTimestamp,
      protocolVersion: activeProtocol?.semver ?? 'v1.0.0',
      protocolSha256: activeProtocol?.contentSha256 ?? 'unfrozen',
      stageProtocolVersions,
      blindLock,
      counts,
      fileContents: fileContents.map((fc) => {
        const cu = resolveBundleFileCountAndUnit(fc.path, fc.content);
        return { ...fc, count: cu.count, unit: cu.unit };
      }),
    });

    const manifestJson = JSON.stringify(manifest, null, 2);
    createBundleChunkSecurityChecker(researcherEmail, osUsername)('replication_manifest.json', manifestJson);
    bundleFiles['replication_manifest.json'] = manifestJson;
    bundleFileEncodings['replication_manifest.json'] = 'utf8';
    reporter.incrementFilesCompleted(fileContents.length + 1);
    reporter.markDone('replication_manifest.json');
    return ok({ manifest, bundleFiles, bundleFileEncodings });
  } catch (e) {
    if (e instanceof BundleAbortedError || signal?.aborted) {
      reporter.markCancelled();
    } else {
      reporter.markError(e instanceof Error ? e.message : String(e));
    }
    throw e;
  }
}
