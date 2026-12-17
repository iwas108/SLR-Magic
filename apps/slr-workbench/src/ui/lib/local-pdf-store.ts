'use client';

import { useMemo, useSyncExternalStore } from 'react';
import type { JourneyRecordRowDto, RecordJourneyDetailDto } from '@/domain/journey/types';
import {
  extractExpectedPdfEntries,
  hasPdfMagicHeader,
  matchLocalPdfToRecord,
  type ExpectedRecordPdfEntry,
  type LocalPdfMatchStatus,
} from '@/domain/reporting/local-pdf-matcher';
import { sha256Bytes } from '@/domain/shared/sha256';

export interface LocalPdfEntry {
  readonly id: string;
  readonly fileName: string;
  readonly bytes: Uint8Array;
  readonly sizeBytes: number;
  readonly sha256: string;
  readonly matchStatus: LocalPdfMatchStatus;
  readonly matchedRecordId: string | null;
  readonly expectedFileName: string | null;
  readonly expectedSha256: string | null;
}

export interface LocalPdfIngestProgress {
  readonly done: number;
  readonly total: number;
  readonly currentFileName: string;
}

export interface LocalPdfStoreState {
  readonly catalog: readonly ExpectedRecordPdfEntry[];
  readonly filesById: Readonly<Record<string, LocalPdfEntry>>;
  readonly bindingByRecordId: Readonly<Record<string, string>>;
  readonly totalBytes: number;
  readonly ingesting: LocalPdfIngestProgress | null;
  readonly warnings: readonly string[];
  readonly lastError: string | null;
}

export interface LocalPdfIngestResult {
  readonly loadedCount: number;
  readonly rejectedFiles: readonly string[];
  readonly warnings: readonly string[];
}

const SINGLE_FILE_WARN_BYTES = 50 * 1024 * 1024;
const TOTAL_RAM_WARN_BYTES = 500 * 1024 * 1024;
const INITIAL_STATE: LocalPdfStoreState = {
  catalog: [], filesById: {}, bindingByRecordId: {},
  totalBytes: 0, ingesting: null, warnings: [], lastError: null,
};

let state: LocalPdfStoreState = INITIAL_STATE;
let nextFileSeq = 1;
const listeners = new Set<() => void>();

function emit(next: LocalPdfStoreState): void {
  state = next;
  for (const l of listeners) l();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function getSnapshot(): LocalPdfStoreState {
  return state;
}

function computeTotalBytes(filesById: Readonly<Record<string, LocalPdfEntry>>): number {
  let sum = 0;
  for (const f of Object.values(filesById)) sum += f.sizeBytes;
  return sum;
}

async function computePdfSha256(bytes: Uint8Array): Promise<string> {
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.subtle?.digest) {
    try {
      const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes.slice().buffer);
      return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
    } catch {
      // Fallback to pure-TS SHA-256 on restricted file:// origins
    }
  }
  return sha256Bytes(bytes);
}

export function initLocalPdfCatalog(
  records: readonly JourneyRecordRowDto[],
  detailsByRecordId: Readonly<Record<string, RecordJourneyDetailDto>>
): void {
  emit({ ...state, catalog: extractExpectedPdfEntries(records, detailsByRecordId) });
}

export function resetLocalPdfStore(): void {
  nextFileSeq = 1;
  emit(INITIAL_STATE);
}

export function openLocalPdfLibraryDrawer(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('slr:open-local-pdf-library'));
  }
}

export async function ingestLocalPdfFiles(
  fileList: FileList | readonly File[],
  opts?: { readonly explicitRecordId?: string | null }
): Promise<LocalPdfIngestResult> {
  const files = Array.from(fileList);
  if (files.length === 0) return { loadedCount: 0, rejectedFiles: [], warnings: [] };

  const filesById = { ...state.filesById };
  const bindingByRecordId = { ...state.bindingByRecordId };
  const rejectedFiles: string[] = [];
  const warnings: string[] = [];
  let loadedCount = 0;

  for (let i = 0; i < files.length; i += 1) {
    const file = files[i]!;
    emit({ ...state, filesById, bindingByRecordId, lastError: null, ingesting: { done: i, total: files.length, currentFileName: file.name } });
    const buf = typeof file.arrayBuffer === 'function' ? await file.arrayBuffer() : await new Response(file).arrayBuffer();
    const bytes = new Uint8Array(buf);
    if (!hasPdfMagicHeader(bytes)) {
      rejectedFiles.push(file.name);
      continue;
    }
    if (bytes.byteLength > SINGLE_FILE_WARN_BYTES) {
      warnings.push(`${file.name} is large (${(bytes.byteLength / (1024 * 1024)).toFixed(1)} MB) and may pause the browser while rendering.`);
    }
    const sha256 = await computePdfSha256(bytes);
    const match = matchLocalPdfToRecord({ fileName: file.name, sha256 }, state.catalog, opts?.explicitRecordId);
    const id = `local-pdf-${nextFileSeq++}`;
    filesById[id] = {
      id, fileName: file.name, bytes, sizeBytes: bytes.byteLength, sha256,
      matchStatus: match.status, matchedRecordId: match.recordId,
      expectedFileName: match.expectedFileName, expectedSha256: match.expectedSha256,
    };
    if (match.recordId) bindingByRecordId[match.recordId] = id;
    loadedCount += 1;
    if (i + 1 < files.length) await new Promise((r) => setTimeout(r, 0));
  }

  const totalBytes = computeTotalBytes(filesById);
  if (totalBytes > TOTAL_RAM_WARN_BYTES) {
    warnings.push(`Total loaded PDFs exceed 500 MB (${(totalBytes / (1024 * 1024)).toFixed(0)} MB) in tab memory.`);
  }
  const lastError = rejectedFiles.length > 0 ? `Skipped non-PDF file(s): ${rejectedFiles.join(', ')}` : null;
  emit({ ...state, filesById, bindingByRecordId, totalBytes, ingesting: null, warnings, lastError });
  return { loadedCount, rejectedFiles, warnings };
}

export function bindLocalPdfToRecord(fileId: string, recordId: string | null): void {
  const file = state.filesById[fileId];
  if (!file) return;
  const bindingByRecordId: Record<string, string> = {};
  for (const [recId, boundId] of Object.entries(state.bindingByRecordId)) {
    if (boundId !== fileId) bindingByRecordId[recId] = boundId;
  }
  if (!recordId) {
    emit({ ...state, bindingByRecordId, filesById: { ...state.filesById, [fileId]: { ...file, matchStatus: 'UNMATCHED', matchedRecordId: null, expectedFileName: null, expectedSha256: null } } });
    return;
  }
  const match = matchLocalPdfToRecord({ fileName: file.fileName, sha256: file.sha256 }, state.catalog, recordId);
  bindingByRecordId[recordId] = fileId;
  emit({ ...state, bindingByRecordId, filesById: { ...state.filesById, [fileId]: { ...file, matchStatus: match.status, matchedRecordId: match.recordId, expectedFileName: match.expectedFileName, expectedSha256: match.expectedSha256 } } });
}

export function unbindLocalPdfRecord(recordId: string): void {
  const boundId = state.bindingByRecordId[recordId];
  if (!boundId) return;
  const bindingByRecordId = { ...state.bindingByRecordId };
  delete bindingByRecordId[recordId];
  const file = state.filesById[boundId];
  const filesById = file
    ? { ...state.filesById, [boundId]: { ...file, matchedRecordId: null, matchStatus: 'UNMATCHED' as const } }
    : state.filesById;
  emit({ ...state, bindingByRecordId, filesById });
}

export function removeLocalPdf(fileId: string): void {
  const filesById = { ...state.filesById };
  delete filesById[fileId];
  const bindingByRecordId: Record<string, string> = {};
  for (const [recId, boundId] of Object.entries(state.bindingByRecordId)) {
    if (boundId !== fileId) bindingByRecordId[recId] = boundId;
  }
  emit({ ...state, filesById, bindingByRecordId, totalBytes: computeTotalBytes(filesById) });
}

export function clearAllLocalPdfs(): void {
  emit({ ...state, filesById: {}, bindingByRecordId: {}, totalBytes: 0, warnings: [], lastError: null });
}

export function ingestEmbeddedPdfEntries(
  entries: ReadonlyArray<{
    readonly recordId: string;
    readonly fileName: string;
    readonly sha256: string;
    readonly bytes: Uint8Array;
  }>
): number {
  if (entries.length === 0) return 0;
  const filesById = { ...state.filesById };
  const bindingByRecordId = { ...state.bindingByRecordId };
  let count = 0;
  for (const item of entries) {
    if (!hasPdfMagicHeader(item.bytes)) continue;
    const match = matchLocalPdfToRecord(
      { fileName: item.fileName, sha256: item.sha256 },
      state.catalog,
      item.recordId
    );
    const targetRecordId = match.recordId ?? item.recordId;
    const existingId = bindingByRecordId[targetRecordId];
    if (existingId && filesById[existingId]?.sha256 === item.sha256) {
      continue;
    }
    const id = `local-pdf-${nextFileSeq++}`;
    filesById[id] = {
      id,
      fileName: item.fileName,
      bytes: item.bytes,
      sizeBytes: item.bytes.byteLength,
      sha256: item.sha256,
      matchStatus: match.status,
      matchedRecordId: targetRecordId,
      expectedFileName: match.expectedFileName,
      expectedSha256: match.expectedSha256,
    };
    bindingByRecordId[targetRecordId] = id;
    count += 1;
  }
  emit({ ...state, filesById, bindingByRecordId, totalBytes: computeTotalBytes(filesById) });
  return count;
}

export function useLocalPdfForRecord(recordId: string | null | undefined): {
  readonly localPdf: LocalPdfEntry | null;
  readonly expectedEntry: ExpectedRecordPdfEntry | null;
} {
  const snap = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return useMemo(() => {
    if (!recordId) return { localPdf: null, expectedEntry: null };
    const boundId = snap.bindingByRecordId[recordId];
    return {
      localPdf: boundId ? (snap.filesById[boundId] ?? null) : null,
      expectedEntry: snap.catalog.find((c) => c.recordId === recordId) ?? null,
    };
  }, [snap, recordId]);
}

export function useLocalPdfLibrary(): LocalPdfStoreState & { readonly files: readonly LocalPdfEntry[] } {
  const snap = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return useMemo(() => ({ ...snap, files: Object.values(snap.filesById) }), [snap]);
}
