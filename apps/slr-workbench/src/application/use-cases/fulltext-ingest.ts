import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { ExtractedDocumentContent } from '@/application/ports';
import {
  assessFullTextHygiene, type FileMatchMethod, type FilePageText,
  type FullTextHygieneReport, type RetrievalEvent, type RetrievalSource, type StoredFile,
} from '@/domain/fulltext/fulltext-rules';
import {
  computeSettingsHash, DEFAULT_PDF_CHECK_SETTINGS, evaluatePdfChecks,
  type FileCheckDecisionAction, type FileCheckDecisionRecord, type FileCheckRecord,
} from '@/domain/fulltext/pdf-checks';
import { normalizeTextForQuoteMatch } from '@/domain/screening/quote-verifier';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import { getResolvedPdfRoot, isAllowedPdfSubpath, persistRawContent } from './pdf-storage-config';
import type { FulltextUseCaseDeps } from './fulltext-dto';

export { persistRawContent };

export interface StoreFullTextFileInput {
  readonly projectId: string;
  readonly recordId: string;
  readonly fileName: string;
  readonly relativePath: string;
  readonly matchedBy: FileMatchMethod;
  readonly source: RetrievalSource;
  readonly detailJson?: string;
  readonly filePath?: string;
  readonly rawContent?: Buffer | Uint8Array | string;
  readonly preExtracted?: ExtractedDocumentContent;
}

export interface StoreFullTextFileOutcome {
  readonly file: StoredFile;
  readonly pageTexts: readonly FilePageText[];
  readonly event: RetrievalEvent;
  readonly fileCheck: FileCheckRecord;
  readonly hygiene: FullTextHygieneReport;
}

export async function storeFullTextFile(
  deps: FulltextUseCaseDeps,
  params: StoreFullTextFileInput
): Promise<Result<StoreFullTextFileOutcome>> {
  if (!deps.projects.findById(params.projectId)) {
    return err('NOT_FOUND', `Project not found (id: ${params.projectId}).`);
  }
  const record = deps.identification.findRecordById(params.projectId, params.recordId);
  if (!record) return err('NOT_FOUND', `Record not found (id: ${params.recordId}).`);

  let buf: Buffer;
  if (params.rawContent !== undefined) {
    if (Buffer.isBuffer(params.rawContent)) buf = params.rawContent;
    else if (params.rawContent instanceof Uint8Array) buf = Buffer.from(params.rawContent);
    else if (typeof params.rawContent === 'string' && params.rawContent.startsWith('data:')) {
      const idx = params.rawContent.indexOf(',');
      buf = Buffer.from(idx >= 0 ? params.rawContent.slice(idx + 1) : params.rawContent, 'base64');
    } else if (typeof params.rawContent === 'string') {
      buf = Buffer.from(params.rawContent, params.rawContent.startsWith('%PDF-') ? 'latin1' : 'utf8');
    } else buf = Buffer.from(params.rawContent);
  } else if (params.filePath) {
    if (!fs.existsSync(params.filePath)) return err('NOT_FOUND', `File not found on disk: ${params.filePath}`);
    buf = fs.readFileSync(params.filePath);
  } else return err('VALIDATION_ERROR', 'Either filePath or rawContent must be provided.');

  const sizeBytes = buf.byteLength;
  const fileSha256 = crypto.createHash('sha256').update(buf).digest('hex');
  const rawHeaderBytes = new Uint8Array(buf.subarray(0, 5));

  let finalRelativePath = params.relativePath;
  const recordIdLast8 = record.id.slice(-8);
  const sha256First12 = fileSha256.slice(0, 12);
  if (params.source === 'MANUAL' || params.matchedBy === 'MANUAL') {
    finalRelativePath = `pdfs/${params.projectId}/manual/${recordIdLast8}_${sha256First12}.pdf`;
  } else if (params.source === 'FOLDER_MATCH' || params.source === 'UNPAYWALL' || params.source === 'PDFISH') {
    finalRelativePath = `pdfs/${params.projectId}/${recordIdLast8}_${sha256First12}.pdf`;
  }

  if (
    (params.rawContent !== undefined || params.source === 'FOLDER_MATCH' || params.source === 'UNPAYWALL' || params.source === 'PDFISH') &&
    isAllowedPdfSubpath(finalRelativePath)
  ) {
    const persistRes = persistRawContent(finalRelativePath, buf);
    if (!persistRes.ok) return persistRes;
  }

  let extracted: ExtractedDocumentContent;
  if (params.preExtracted) {
    extracted = params.preExtracted;
  } else {
    extracted = await deps.pdfTextExtractor.extractPagesFromContent({
      fileName: params.fileName,
      rawTextOrPdfContent: buf.toString('latin1'),
    });
  }

  const hygiene = assessFullTextHygiene(extracted.pages);

  const configuredMaxMb = deps.appSettings.get<number>('system.max_pdf_size_mb');
  const maxPdfBytes = (typeof configuredMaxMb === 'number' && configuredMaxMb >= 5 ? configuredMaxMb : 50) * 1024 * 1024;
  const checkSettings = {
    ...DEFAULT_PDF_CHECK_SETTINGS,
    maxFileSizeBytes: maxPdfBytes,
  };

  const checkResult = evaluatePdfChecks(
    {
      fileSizeBytes: sizeBytes,
      rawHeaderBytes,
      pageCount: extracted.pageCount,
      pageTexts: extracted.pages.map((p) => p.textRaw),
      recordDoi: record.doiNorm ?? null,
      recordTitle: record.title ?? null,
      extractionFailed: extracted.extractionFailed ?? false,
    },
    checkSettings
  );

  const nowMs = deps.clock.nowMs();
  const nowIso = deps.clock.nowIso();
  const fileId = generateUlid(nowMs, deps.clock.randomBytes(10));
  const eventId = generateUlid(nowMs, deps.clock.randomBytes(10));
  const checkId = generateUlid(nowMs, deps.clock.randomBytes(10));

  const file: StoredFile = {
    id: fileId, projectId: params.projectId, recordId: record.id,
    relativePath: finalRelativePath, fileName: params.fileName,
    fileSha256, sizeBytes, pageCount: extracted.pageCount,
    matchedBy: params.matchedBy, createdAt: nowIso,
  };

  const pageTexts: FilePageText[] = extracted.pages.map((p) => ({
    id: generateUlid(nowMs, deps.clock.randomBytes(10)),
    projectId: params.projectId, fileId,
    pageNumber: p.pageNumber, textRaw: p.textRaw,
    textNorm: normalizeTextForQuoteMatch(p.textRaw),
    extractorVersion: extracted.extractorVersion ?? 2, // invariant-ok: default v2 extractor on new ingests
    createdAt: nowIso,
  }));

  let detailObj: Record<string, unknown> = {
    outcome: 'SUCCESS',
    fileName: params.fileName,
    pageCount: extracted.pageCount,
  };
  if (params.detailJson) {
    try {
      detailObj = { ...detailObj, ...JSON.parse(params.detailJson) };
    } catch {
      // ignore
    }
  }

  const event: RetrievalEvent = {
    id: eventId,
    projectId: params.projectId,
    recordId: record.id,
    status: 'RETRIEVED',
    source: params.source,
    notRetrievedReason: null,
    fileId,
    detailJson: JSON.stringify(detailObj),
    createdAt: nowIso,
  };

  const fileCheck: FileCheckRecord = {
    id: checkId, projectId: params.projectId, fileId,
    status: checkResult.status, reasonsJson: JSON.stringify(checkResult.reasons),
    titleSimilarity: checkResult.titleSimilarityScore, matchedRule: checkResult.matchedRule,
    settingsJson: JSON.stringify(DEFAULT_PDF_CHECK_SETTINGS),
    settingsHash: computeSettingsHash(DEFAULT_PDF_CHECK_SETTINGS), checkedAt: nowIso,
  };

  deps.fulltexts.insertFileWithTextsAndEvent(params.projectId, file, pageTexts, event, fileCheck);

  deps.auditEvents.insertProjectScoped(params.projectId, {
    id: generateUlid(nowMs, deps.clock.randomBytes(10)),
    eventType: 'FULLTEXT_ATTACHED_FILE', entityType: 'record', entityId: record.id,
    payloadJson: JSON.stringify({ fileId, fileName: params.fileName, pageCount: extracted.pageCount, status: checkResult.status }),
    createdAt: nowIso,
  });

  return ok({ file, pageTexts, event, fileCheck, hygiene });
}

export function recordFileCheckDecision(
  deps: FulltextUseCaseDeps,
  projectId: string,
  input: { readonly fileId: string; readonly action: FileCheckDecisionAction; readonly note?: string }
): Result<FileCheckDecisionRecord> {
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  const file = deps.fulltexts.findFileById(projectId, input.fileId);
  if (!file) return err('NOT_FOUND', `File not found (id: ${input.fileId}).`);
  const nowMs = deps.clock.nowMs();
  const nowIso = deps.clock.nowIso();
  const decision: FileCheckDecisionRecord = {
    id: generateUlid(nowMs, deps.clock.randomBytes(10)),
    projectId, fileId: file.id, action: input.action, note: (input.note ?? '').trim(), actor: 'HUMAN', createdAt: nowIso,
  };
  deps.fulltexts.insertFileCheckDecision(projectId, decision);
  deps.auditEvents.insertProjectScoped(projectId, {
    id: generateUlid(nowMs, deps.clock.randomBytes(10)),
    eventType: 'FULLTEXT_CHECK_DECISION_RECORDED', entityType: 'file', entityId: file.id,
    payloadJson: JSON.stringify({ action: input.action, note: decision.note }), createdAt: nowIso,
  });
  return ok(decision);
}

export function runFileCheckForStoredFile(
  deps: FulltextUseCaseDeps,
  projectId: string,
  fileId: string
): Result<FileCheckRecord> {
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (${projectId}).`);
  const file = deps.fulltexts.findFileById(projectId, fileId);
  if (!file) return err('NOT_FOUND', `File not found (${fileId}).`);
  const record = deps.identification.findRecordById(projectId, file.recordId);
  if (!record) return err('NOT_FOUND', `Record not found (${file.recordId}).`);

  const pages = deps.fulltexts.listFileTextsByFile(projectId, file.id);
  let rawHeaderBytes = pages.length > 0 ? new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]) : new Uint8Array(0);
  const relNorm = file.relativePath ? file.relativePath.replace(/\\/g, '/') : '';
  const absCandidate = relNorm ? (path.isAbsolute(relNorm) ? relNorm : path.resolve(getResolvedPdfRoot(), relNorm)) : '';
  const diskTarget = absCandidate && fs.existsSync(absCandidate) ? absCandidate : (file.relativePath && fs.existsSync(file.relativePath) ? file.relativePath : '');
  if (diskTarget) {
    try {
      const b = Buffer.alloc(5);
      const fd = fs.openSync(diskTarget, 'r');
      const readLen = fs.readSync(fd, b, 0, 5, 0);
      fs.closeSync(fd);
      rawHeaderBytes = new Uint8Array(b.subarray(0, readLen));
    } catch { rawHeaderBytes = new Uint8Array(0); }
  }

  const checkResult = evaluatePdfChecks(
    {
      fileSizeBytes: file.sizeBytes,
      rawHeaderBytes,
      pageCount: file.pageCount ?? pages.length,
      pageTexts: pages.map((p) => p.textRaw),
      recordDoi: record.doiNorm ?? null,
      recordTitle: record.title ?? null,
      extractionFailed: false,
    },
    DEFAULT_PDF_CHECK_SETTINGS
  );

  const nowMs = deps.clock.nowMs();
  const nowIso = deps.clock.nowIso();
  const fileCheck: FileCheckRecord = {
    id: generateUlid(nowMs, deps.clock.randomBytes(10)),
    projectId, fileId: file.id, status: checkResult.status,
    reasonsJson: JSON.stringify(checkResult.reasons), titleSimilarity: checkResult.titleSimilarityScore,
    matchedRule: checkResult.matchedRule, settingsJson: JSON.stringify(DEFAULT_PDF_CHECK_SETTINGS),
    settingsHash: computeSettingsHash(DEFAULT_PDF_CHECK_SETTINGS), checkedAt: nowIso,
  };
  deps.fulltexts.insertFileCheck(projectId, fileCheck);
  deps.auditEvents.insertProjectScoped(projectId, {
    id: generateUlid(nowMs, deps.clock.randomBytes(10)),
    eventType: 'FULLTEXT_CHECK_RUN', entityType: 'file', entityId: file.id,
    payloadJson: JSON.stringify({ fileId: file.id, status: checkResult.status }), createdAt: nowIso,
  });
  return ok(fileCheck);
}

export function runMissingFileChecks(
  deps: FulltextUseCaseDeps,
  projectId: string
): Result<{ readonly checkedCount: number }> {
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (${projectId}).`);
  const files = deps.fulltexts.listFiles(projectId);
  const existingChecks = deps.fulltexts.listFileChecks(projectId);
  const checkedFileIds = new Set(existingChecks.map((c) => c.fileId));
  let checkedCount = 0;
  for (const f of files) {
    if (!checkedFileIds.has(f.id)) {
      const res = runFileCheckForStoredFile(deps, projectId, f.id);
      if (res.ok) checkedCount++;
    }
  }
  return ok({ checkedCount });
}

export function rerunAllFileChecks(
  deps: FulltextUseCaseDeps,
  projectId: string
): Result<{ readonly checkedCount: number }> {
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (${projectId}).`);
  const files = deps.fulltexts.listFiles(projectId);
  let checkedCount = 0;
  for (const f of files) {
    const res = runFileCheckForStoredFile(deps, projectId, f.id);
    if (res.ok) checkedCount++;
  }
  return ok({ checkedCount });
}
