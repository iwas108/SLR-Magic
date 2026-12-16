import fs from 'node:fs';
import path from 'node:path';
import {
  computeEffectiveRetrievalState,
  type StoredFile,
} from '@/domain/fulltext/fulltext-rules';
import type {
  FileCheckDecisionRecord,
  FileCheckRecord,
} from '@/domain/fulltext/pdf-checks';
import {
  computeRetrievalProgressReport,
  type ProgressRecordState,
  type ProgressSoughtRecord,
  type RetrievalProgressReport,
  type UnpaywallStoredStatus,
} from '@/domain/fulltext/retrieval-progress';
import { err, ok, type Result } from '@/domain/shared/result';
import type { FulltextUseCaseDeps } from './fulltext-dto';
import { getResolvedPdfRoot } from './pdf-storage-config';
import { listStage1IncludedCanonicalRecords } from './fulltext-use-cases';

export function getRetrievalProgress(
  deps: FulltextUseCaseDeps,
  projectId: string
): Result<RetrievalProgressReport> {
  if (!deps.projects.findById(projectId)) {
    return err('NOT_FOUND', `Project not found (id: ${projectId}).`);
  }

  const repoRoot = getResolvedPdfRoot();
  const soughtCanonical = listStage1IncludedCanonicalRecords(deps, projectId);
  const files = deps.fulltexts.listFiles(projectId);
  const events = deps.fulltexts.listRetrievalEvents(projectId);
  const fileChecks = deps.fulltexts.listFileChecks(projectId);
  const fileDecisions = deps.fulltexts.listFileCheckDecisions(projectId);
  const v2FileIds = deps.fulltexts.listFileIdsWithV2Text(projectId);
  const unpaywallCache = deps.fulltexts.listUnpaywallCacheEntries(projectId);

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

  const checkByFileId = new Map<string, FileCheckRecord>();
  for (const c of fileChecks) checkByFileId.set(c.fileId, c);

  const decisionByFileId = new Map<string, FileCheckDecisionRecord>();
  for (const d of fileDecisions) decisionByFileId.set(d.fileId, d);

  const soughtRecords: ProgressSoughtRecord[] = soughtCanonical.map((rec) => ({
    id: rec.id,
    title: rec.title,
    doi: rec.doi,
    doiNorm: rec.doiNorm,
    year: rec.year,
    authors: rec.authors,
  }));

  const effectiveStates = new Map<string, ProgressRecordState>();

  for (const rec of soughtCanonical) {
    const recFiles = filesByRecordId.get(rec.id) ?? [];
    const recEvents = eventsByRecordId.get(rec.id) ?? [];
    const latestFile = recFiles.length > 0 ? recFiles[recFiles.length - 1]! : null;
    const latestDecision = latestFile ? (decisionByFileId.get(latestFile.id) ?? null) : null;

    const baseState = computeEffectiveRetrievalState({
      recordId: rec.id,
      events: recEvents,
      files: recFiles,
      pages: [],
      latestFileDecision: latestDecision,
    });

    const effectiveActiveFile = baseState.activeFile;
    let isMissingOnDisk = false;
    if (effectiveActiveFile) {
      const diskPath = path.resolve(repoRoot, effectiveActiveFile.relativePath);
      if (!fs.existsSync(diskPath)) {
        isMissingOnDisk = true;
      }
    }

    const fileCheck = effectiveActiveFile ? checkByFileId.get(effectiveActiveFile.id) : null;
    const fileDec = effectiveActiveFile ? decisionByFileId.get(effectiveActiveFile.id) : null;
    const checksPassed = Boolean(
      fileCheck?.status === 'OK' || fileDec?.action === 'CONFIRM'
    );
    const hasV2Text = effectiveActiveFile ? v2FileIds.has(effectiveActiveFile.id) : false;

    let unpaywallStatus: UnpaywallStoredStatus = 'NOT_CHECKED';
    // Check events first
    for (let i = recEvents.length - 1; i >= 0; i--) {
      const ev = recEvents[i]!;
      if (ev.source === 'UNPAYWALL' && ev.detailJson) {
        try {
          const detail = JSON.parse(ev.detailJson);
          if (detail.oaStatus) {
            unpaywallStatus = detail.oaStatus;
            break;
          }
          if (detail.outcome === 'SUCCESS') {
            unpaywallStatus = 'OA_PDF';
            break;
          }
          if (detail.outcome === 'OA_LANDING_ONLY') {
            unpaywallStatus = 'OA_LANDING_ONLY';
            break;
          }
          if (detail.outcome === 'PAYWALLED' || detail.outcome === 'NOT_FOUND') {
            unpaywallStatus = 'CLOSED';
            break;
          }
        } catch { /* ignore */ }
      }
    }

    if (unpaywallStatus === 'NOT_CHECKED' && rec.doiNorm) {
      const cached = unpaywallCache.get(rec.doiNorm.toLowerCase().trim());
      if (cached && cached.oaStatus !== 'ERROR') {
        unpaywallStatus = cached.oaStatus;
      }
    }

    effectiveStates.set(rec.id, {
      status: baseState.status,
      notRetrievedReason: baseState.notRetrievedReason,
      activeFile: effectiveActiveFile
        ? {
            id: effectiveActiveFile.id,
            fileName: effectiveActiveFile.fileName,
            relativePath: effectiveActiveFile.relativePath,
            isMissingOnDisk,
            checksPassed,
          }
        : null,
      latestRetrievedAt: baseState.latestEvent?.createdAt ?? null,
      hasV2Text,
      unpaywallStatus,
    });
  }

  const report = computeRetrievalProgressReport({
    soughtRecords,
    effectiveStates,
    nowMs: deps.clock.nowMs(),
  });

  return ok(report);
}
