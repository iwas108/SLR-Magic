import path from 'node:path';
import fs from 'node:fs';
import {
  classifyPdfishQueryResults,
  type PdfishRecordSummary,
} from '@/domain/fulltext/pdfish-grouping';
import { computeEffectiveRetrievalState, type StoredFile } from '@/domain/fulltext/fulltext-rules';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import type {
  FulltextUseCaseDeps,
  PdfishImportResultDto,
  PdfishPreviewSummaryDto,
  PdfishRecordLookupResultDto,
} from './fulltext-dto';
import { storeFullTextFile } from './fulltext-ingest';
import { getResolvedPdfRoot } from './pdf-storage-config';
import { listStage1IncludedCanonicalRecords } from './fulltext-use-cases';
import { resolveEffectivePdfishConfig } from './fulltext-pdfish-config';

export {
  DEFAULT_PDFISH_CONFIG,
  getPdfishConfig,
  updatePdfishConfig,
  testPdfishConnection,
} from './fulltext-pdfish-config';
export { pushQueueToPdfish } from './fulltext-pdfish-push';

export async function previewPdfishImport(
  deps: FulltextUseCaseDeps,
  projectId: string,
  options?: { readonly baseUrl?: string; readonly batchId?: string }
): Promise<Result<PdfishPreviewSummaryDto>> {
  const resolved = resolveEffectivePdfishConfig(deps, projectId, options?.baseUrl);
  if (!resolved.ok) return resolved;
  const { baseUrl, batchId: defaultBatchId } = resolved.value;
  if (!deps.pdfishClient) return err('CONFLICT', 'PDFish client is not configured.');

  const soughtCanonical = listStage1IncludedCanonicalRecords(deps, projectId);
  const candidatePool = soughtCanonical.length > 0
    ? soughtCanonical
    : deps.identification.listRecords(projectId).filter((r) => r.canonicalIntoId === null);

  const files = deps.fulltexts.listFiles(projectId);
  const events = deps.fulltexts.listRetrievalEvents(projectId);
  const fileChecks = deps.fulltexts.listFileChecks(projectId);
  const fileDecisions = deps.fulltexts.listFileCheckDecisions(projectId);
  const repoRoot = getResolvedPdfRoot();

  const filesByRecordId = new Map<string, StoredFile[]>();
  for (const f of files) {
    const arr = filesByRecordId.get(f.recordId);
    if (arr) arr.push(f);
    else filesByRecordId.set(f.recordId, [f]);
  }
  const eventsByRecordId = new Map<string, typeof events>();
  for (const e of events) {
    const arr = eventsByRecordId.get(e.recordId);
    if (arr) arr.push(e);
    else eventsByRecordId.set(e.recordId, [e]);
  }
  const checkByFileId = new Map(fileChecks.map((c) => [c.fileId, c]));
  const decisionByFileId = new Map(fileDecisions.map((d) => [d.fileId, d]));

  const effectiveStates = new Map<string, {
    status: 'SOUGHT' | 'RETRIEVED' | 'NOT_RETRIEVED';
    activeFile?: { id: string; fileName: string; isMissingOnDisk?: boolean; checksPassed?: boolean };
  }>();

  for (const rec of candidatePool) {
    const recFiles = filesByRecordId.get(rec.id) ?? [];
    const recEvents = eventsByRecordId.get(rec.id) ?? [];
    const latestFile = recFiles.length > 0 ? recFiles[recFiles.length - 1]! : null;
    const latestDecision = latestFile ? (decisionByFileId.get(latestFile.id) ?? null) : null;

    const baseState = computeEffectiveRetrievalState({
      recordId: rec.id, events: recEvents, files: recFiles, pages: [], latestFileDecision: latestDecision,
    });

    let isMissingOnDisk = false;
    let checksPassed = false;
    if (baseState.activeFile) {
      const diskPath = path.resolve(repoRoot, baseState.activeFile.relativePath);
      if (!fs.existsSync(diskPath)) isMissingOnDisk = true;
      const check = checkByFileId.get(baseState.activeFile.id);
      checksPassed = Boolean(check?.status === 'OK' || latestDecision?.action === 'CONFIRM');
    }

    effectiveStates.set(rec.id, {
      status: baseState.status,
      activeFile: baseState.activeFile ? {
        id: baseState.activeFile.id, fileName: baseState.activeFile.fileName, isMissingOnDisk, checksPassed,
      } : undefined,
    });
  }

  const recordIds = candidatePool.map((r) => r.id);
  const batchId = options?.batchId ?? defaultBatchId;

  let queryOutcome;
  try {
    queryOutcome = await deps.pdfishClient.queryRecords({ baseUrl, recordIds, batchId });
  } catch (e) {
    return err('CONFLICT', `PDFish query failed: ${e instanceof Error ? e.message : 'Unknown error'}`);
  }
  if (queryOutcome.status === 'ERROR') return err('CONFLICT', queryOutcome.reason || 'PDFish query failed.');

  const pdfishRecords: Record<string, PdfishRecordSummary> = {};
  for (const [id, rec] of Object.entries(queryOutcome.records)) {
    pdfishRecords[id] = {
      recordId: rec.recordId, isValid: rec.isValid, validityReason: rec.validityReason,
      retrievalStatus: rec.retrievalStatus, title: rec.title, doi: rec.doi,
      fileSizeBytes: rec.fileSizeBytes, pageCount: rec.pageCount,
      titleMatchScore: rec.titleMatchScore, verificationNote: rec.verificationNote,
      sha256: rec.sha256, downloadUrl: rec.downloadUrl,
    };
  }

  const summary = classifyPdfishQueryResults({
    soughtRecords: candidatePool.map((r) => ({ id: r.id, title: r.title, doi: r.doiNorm ?? r.doi })),
    effectiveStates,
    pdfishRecords,
  });

  return ok({ baseUrl, summary });
}

export async function importPdfishRecords(
  deps: FulltextUseCaseDeps,
  projectId: string,
  input: { readonly recordIds: readonly string[]; readonly baseUrl?: string; readonly batchId?: string },
  options?: {
    readonly shouldCancel?: () => boolean;
    readonly onProgress?: (done: number, total: number, partialResult: PdfishImportResultDto) => void;
  }
): Promise<Result<PdfishImportResultDto>> {
  const resolved = resolveEffectivePdfishConfig(deps, projectId, input.baseUrl);
  if (!resolved.ok) return resolved;
  const { baseUrl, batchId: defaultBatchId } = resolved.value;
  if (!deps.pdfishClient) return err('CONFLICT', 'PDFish client is not configured.');

  const batchId = input.batchId ?? defaultBatchId;
  let attachedCount = 0;
  const failedChecks: Array<{ fileName: string; recordId: string; reason: string }> = [];
  const errors: Array<{ recordId: string; reason: string }> = [];
  const total = input.recordIds.length;

  for (let i = 0; i < input.recordIds.length; i++) {
    if (options?.shouldCancel?.()) break;
    const recordId = input.recordIds[i]!;
    const record = deps.identification.findRecordById(projectId, recordId);
    if (!record) {
      errors.push({ recordId, reason: 'Record not found in project' });
      options?.onProgress?.(i + 1, total, { attachedCount, skippedCount: 0, failedChecksCount: failedChecks.length, failedChecks, errors });
      continue;
    }

    let expectedSha256: string | null = null;
    try {
      const lookup = await deps.pdfishClient.getRecord({ baseUrl, recordId, batchId });
      expectedSha256 = lookup.record?.sha256 ?? null;
    } catch {
      // proceed without pre-lookup SHA if endpoint unavailable
    }

    let pdfBytes: Buffer;
    try {
      pdfBytes = await deps.pdfishClient.downloadPdf({ baseUrl, recordId, batchId, expectedSha256 });
    } catch (e) {
      errors.push({ recordId, reason: e instanceof Error ? e.message : 'Download failed' });
      options?.onProgress?.(i + 1, total, { attachedCount, skippedCount: 0, failedChecksCount: failedChecks.length, failedChecks, errors });
      continue;
    }

    const fileName = `${recordId}.pdf`;
    const storeRes = await storeFullTextFile(deps, {
      projectId, recordId, fileName,
      relativePath: path.posix.join('pdfs', projectId, fileName),
      matchedBy: 'PDFISH_RECORD_ID', source: 'PDFISH', rawContent: pdfBytes,
      detailJson: JSON.stringify({ source: 'PDFISH', baseUrl, batchId }),
    });

    if (!storeRes.ok) {
      errors.push({ recordId, reason: storeRes.error });
      options?.onProgress?.(i + 1, total, { attachedCount, skippedCount: 0, failedChecksCount: failedChecks.length, failedChecks, errors });
      continue;
    }
    attachedCount += 1;
    if (storeRes.value.fileCheck.status !== 'OK') {
      let reasons: string = storeRes.value.fileCheck.status;
      try {
        const parsed = JSON.parse(storeRes.value.fileCheck.reasonsJson);
        if (Array.isArray(parsed) && parsed.length > 0) reasons = parsed.join(', ');
      } catch { /* ignore */ }
      failedChecks.push({ fileName, recordId, reason: reasons });
    }

    if (options?.onProgress) {
      options.onProgress(i + 1, total, {
        attachedCount,
        skippedCount: 0,
        failedChecksCount: failedChecks.length,
        failedChecks,
        errors,
      });
    }
  }

  deps.auditEvents.insertProjectScoped(projectId, {
    id: generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10)),
    eventType: 'FULLTEXT_PDFISH_ATTACHED', entityType: 'project', entityId: projectId,
    payloadJson: JSON.stringify({ attachedCount, failedChecksCount: failedChecks.length, errorsCount: errors.length }),
    createdAt: deps.clock.nowIso(),
  });

  return ok({ attachedCount, skippedCount: 0, failedChecksCount: failedChecks.length, failedChecks, errors });
}

export async function lookupPdfishForRecord(
  deps: FulltextUseCaseDeps,
  projectId: string,
  input: { readonly recordId: string; readonly baseUrl?: string }
): Promise<Result<PdfishRecordLookupResultDto>> {
  const resolved = resolveEffectivePdfishConfig(deps, projectId, input.baseUrl);
  if (!resolved.ok) return resolved;
  const { baseUrl, batchId } = resolved.value;
  if (!deps.pdfishClient) return err('CONFLICT', 'PDFish client is not configured.');

  const record = deps.identification.findRecordById(projectId, input.recordId);
  if (!record) return err('NOT_FOUND', `Record not found (${input.recordId}).`);

  let lookup;
  try {
    lookup = await deps.pdfishClient.getRecord({ baseUrl, recordId: record.id, batchId });
  } catch (e) {
    return ok({
      recordId: record.id,
      status: 'ERROR',
      isValid: false,
      validityReason: e instanceof Error ? e.message : 'Lookup failed',
    });
  }

  if (lookup.status !== 'FOUND' || !lookup.record) {
    return ok({
      recordId: record.id,
      status: lookup.status,
      isValid: false,
      validityReason: lookup.reason || 'Record not found in PDFish database',
    });
  }

  const rec = lookup.record;
  return ok({
    recordId: record.id,
    status: 'FOUND',
    isValid: rec.isValid,
    retrievalStatus: rec.retrievalStatus,
    validityReason: rec.validityReason || (rec.isValid ? 'Valid PDF available in PDFish' : 'Invalid PDF'),
    title: rec.title,
    doi: rec.doi,
    fileSizeBytes: rec.fileSizeBytes,
    pageCount: rec.pageCount,
    titleMatchScore: rec.titleMatchScore,
  });
}
