import { validatePdfishFolderId } from '@/domain/fulltext/pdfish-csv';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import type { PdfishQueuePushSummary, PdfishQueueSyncMode } from '../ports';
import type { FulltextUseCaseDeps } from './fulltext-dto';
import { buildProjectPdfishQueueCsv } from './fulltext-export-use-cases';
import { resolveEffectivePdfishConfig, updatePdfishConfig } from './fulltext-pdfish-config';

export interface PdfishQueuePushResultDto {
  readonly baseUrl: string;
  readonly batchId: string;
  readonly uniqueFolderId: string;
  readonly batchUrl: string;
  readonly exportedCount: number;
  readonly missingDoiExcludedCount: number;
  readonly syncMode: PdfishQueueSyncMode;
  readonly totalRecords: number;
  readonly summary: PdfishQueuePushSummary;
}

export async function pushQueueToPdfish(
  deps: FulltextUseCaseDeps,
  projectId: string,
  input: {
    readonly uniqueFolderId: string;
    readonly syncMode?: PdfishQueueSyncMode;
    readonly baseUrl?: string;
  }
): Promise<Result<PdfishQueuePushResultDto>> {
  const resolved = resolveEffectivePdfishConfig(deps, projectId, input.baseUrl);
  if (!resolved.ok) {
    return resolved;
  }
  const { baseUrl } = resolved.value;

  const folderRes = validatePdfishFolderId(input.uniqueFolderId);
  if (!folderRes.ok) return err('VALIDATION_ERROR', folderRes.error);
  const uniqueFolderId = folderRes.folderId;

  if (!deps.pdfishClient) return err('CONFLICT', 'PDFish client is not configured.');
  if (!deps.pdfishClient.pushQueueCsv) {
    return err('CONFLICT', 'Configured PDFish client does not support direct queue push.');
  }

  const built = buildProjectPdfishQueueCsv(deps, projectId);
  if (built.exportableCount === 0) {
    const reason = built.missingDoiPendingCount > 0
      ? `All ${built.missingDoiPendingCount} pending record(s) are missing a valid DOI; PDFish requires a valid DOI.`
      : 'No pending retrieval records with a valid DOI to send to PDFish.';
    return err('VALIDATION_ERROR', reason);
  }

  const syncMode: PdfishQueueSyncMode = input.syncMode ?? 'replace_sought';
  const outcome = await deps.pdfishClient.pushQueueCsv({
    baseUrl,
    csvContent: built.csv,
    fileName: `retrieval_queue_${projectId}.csv`,
    uniqueFolderId,
    syncMode,
  });

  if (outcome.status !== 'SUCCESS') {
    return err('CONFLICT', outcome.reason || 'Failed to push queue to PDFish.');
  }

  const batchId = outcome.batchId ?? `batch_${uniqueFolderId}`;
  const batchUrl = outcome.batchUrl ?? `/?batch_id=${encodeURIComponent(batchId)}`;
  const summary = outcome.summary ?? {
    receivedRows: built.exportableCount,
    insertedCount: built.exportableCount,
    updatedCount: 0,
    preservedExistingPdfCount: 0,
    prunedStaleSoughtCount: 0,
    skippedInvalidDoiCount: 0,
    soughtReadyCount: built.exportableCount,
    alreadyVerifiedOnDiskCount: 0,
  };

  updatePdfishConfig(deps, { enabled: true, baseUrl, batchId });

  deps.auditEvents.insertProjectScoped(projectId, {
    id: generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10)),
    eventType: 'FULLTEXT_PDFISH_QUEUE_PUSHED',
    entityType: 'project',
    entityId: projectId,
    payloadJson: JSON.stringify({
      baseUrl,
      batchId,
      uniqueFolderId,
      syncMode,
      exportedCount: built.exportableCount,
      missingDoiExcludedCount: built.missingDoiPendingCount,
    }),
    createdAt: deps.clock.nowIso(),
  });

  return ok({
    baseUrl,
    batchId,
    uniqueFolderId,
    batchUrl,
    exportedCount: built.exportableCount,
    missingDoiExcludedCount: built.missingDoiPendingCount,
    syncMode,
    totalRecords: outcome.totalRecords ?? summary.soughtReadyCount,
    summary,
  });
}
