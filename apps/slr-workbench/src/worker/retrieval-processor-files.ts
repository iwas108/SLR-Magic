import type { AppContainer } from '@/infra/container';
import type { GeminiRequestRecord } from '@/domain/worker/gemini-requests-types';
import {
  bulkMatchFullTextFolder,
  acceptFolderMatchProposals,
} from '@/application/use-cases/fulltext-folder-match';
import type { AcceptFolderMatchProposalsInput } from '@/application/use-cases/fulltext-dto';
import { rescanFolderForRecord } from '@/application/use-cases/fulltext-rescan';
import { attachManualFullText } from '@/application/use-cases/fulltext-manual-attach';
import {
  runFileCheckForStoredFile,
  runMissingFileChecks,
  rerunAllFileChecks,
} from '@/application/use-cases/fulltext-ingest';
import { reextractFullTextsV2 } from '@/application/use-cases/fulltext-reextract-use-cases';
import { reextractProjectToV3 } from '@/application/use-cases/fulltext-v3-and-bulk-use-cases';
import { extractPdfWithWorker } from '@/infra/fulltext/pdf-text-extractor';

export async function processFilesRetrieval(
  container: AppContainer,
  request: GeminiRequestRecord,
  payload: Record<string, unknown>,
  reportProgress: (done: number, total: number, partial?: unknown) => void,
  isCancelled: () => boolean
): Promise<boolean> {
  const projectId = request.projectId;

  switch (request.kind) {
    case 'RETRIEVAL_SCAN_FOLDER': {
      if (!projectId) {
        container.geminiRequests.failRequest(request.id, 'MISSING_PROJECT', 'Project ID is required', container.clock.nowIso());
        return true;
      }
      const res = await bulkMatchFullTextFolder(
        container,
        projectId,
        typeof payload.folderPath === 'string' ? payload.folderPath : undefined,
        { previewOnly: Boolean(payload.previewOnly) }
      );
      const finishIso = container.clock.nowIso();
      if (res.ok) {
        container.geminiRequests.completeRequest(request.id, JSON.stringify({ summary: res.value }), finishIso);
      } else {
        container.geminiRequests.failRequest(request.id, 'SCAN_FAILED', res.error, finishIso);
      }
      return true;
    }

    case 'RETRIEVAL_ACCEPT_PROPOSALS': {
      if (!projectId) {
        container.geminiRequests.failRequest(request.id, 'MISSING_PROJECT', 'Project ID is required', container.clock.nowIso());
        return true;
      }
      const res = await acceptFolderMatchProposals(
        container,
        projectId,
        {
          folderPath: typeof payload.folderPath === 'string' ? payload.folderPath : undefined,
          methodFilter: payload.methodFilter as 'ALL' | 'DOI' | 'TITLE_SIMILARITY' | undefined,
          proposals: Array.isArray(payload.proposals)
            ? (payload.proposals as AcceptFolderMatchProposalsInput['proposals'])
            : undefined,
        },
        {
          shouldCancel: isCancelled,
          onProgress: (done, total) => reportProgress(done, total),
        }
      );
      const finishIso = container.clock.nowIso();
      if (isCancelled()) {
        container.geminiRequests.cancelRequest(request.id, finishIso);
        return true;
      }
      if (res.ok) {
        container.geminiRequests.completeRequest(request.id, JSON.stringify(res.value), finishIso);
      } else {
        container.geminiRequests.failRequest(request.id, 'ACCEPT_FAILED', res.error, finishIso);
      }
      return true;
    }

    case 'RETRIEVAL_RESCAN_RECORD': {
      if (!projectId) {
        container.geminiRequests.failRequest(request.id, 'MISSING_PROJECT', 'Project ID is required', container.clock.nowIso());
        return true;
      }
      const res = await rescanFolderForRecord(container, projectId, {
        recordId: String(payload.recordId ?? ''),
        folderPath: typeof payload.folderPath === 'string' ? payload.folderPath : undefined,
      });
      const finishIso = container.clock.nowIso();
      if (res.ok) {
        container.geminiRequests.completeRequest(request.id, JSON.stringify(res.value), finishIso);
      } else {
        container.geminiRequests.failRequest(request.id, 'RESCAN_FAILED', res.error, finishIso);
      }
      return true;
    }

    case 'RETRIEVAL_ATTACH_MANUAL': {
      if (!projectId) {
        container.geminiRequests.failRequest(request.id, 'MISSING_PROJECT', 'Project ID is required', container.clock.nowIso());
        return true;
      }
      const res = await attachManualFullText(container, projectId, {
        recordId: String(payload.recordId ?? ''),
        fileName: String(payload.fileName ?? ''),
        rawContent: String(payload.rawContent ?? ''),
      });
      const finishIso = container.clock.nowIso();
      if (res.ok) {
        container.geminiRequests.completeRequest(request.id, JSON.stringify(res.value), finishIso);
      } else {
        container.geminiRequests.failRequest(request.id, 'ATTACH_FAILED', res.error, finishIso);
      }
      return true;
    }

    case 'RETRIEVAL_RUN_CHECKS': {
      if (!projectId) {
        container.geminiRequests.failRequest(request.id, 'MISSING_PROJECT', 'Project ID is required', container.clock.nowIso());
        return true;
      }
      const fileId = typeof payload.fileId === 'string' ? payload.fileId : undefined;
      const res = fileId
        ? runFileCheckForStoredFile(container, projectId, fileId)
        : runMissingFileChecks(container, projectId);
      const finishIso = container.clock.nowIso();
      if (res.ok) {
        container.geminiRequests.completeRequest(request.id, JSON.stringify({ result: res.value }), finishIso);
      } else {
        container.geminiRequests.failRequest(request.id, 'CHECKS_FAILED', res.error, finishIso);
      }
      return true;
    }

    case 'RETRIEVAL_RERUN_ALL_CHECKS': {
      if (!projectId) {
        container.geminiRequests.failRequest(request.id, 'MISSING_PROJECT', 'Project ID is required', container.clock.nowIso());
        return true;
      }
      const res = rerunAllFileChecks(container, projectId);
      const finishIso = container.clock.nowIso();
      if (res.ok) {
        container.geminiRequests.completeRequest(request.id, JSON.stringify({ result: res.value }), finishIso);
      } else {
        container.geminiRequests.failRequest(request.id, 'CHECKS_FAILED', res.error, finishIso);
      }
      return true;
    }

    case 'RETRIEVAL_REEXTRACT_V2': {
      if (!projectId) {
        container.geminiRequests.failRequest(request.id, 'MISSING_PROJECT', 'Project ID is required', container.clock.nowIso());
        return true;
      }
      const res = await reextractFullTextsV2(
        { ...container, extractPdfPages: extractPdfWithWorker },
        projectId,
        {
          offset: typeof payload.offset === 'number' ? payload.offset : undefined,
          limit: typeof payload.limit === 'number' ? payload.limit : undefined,
          shouldCancel: isCancelled,
          onProgress: (done, total) => reportProgress(done, total, { result: { reextractedCount: done, skippedCount: 0, failedCount: 0, failures: [] } }),
        }
      );
      const finishIso = container.clock.nowIso();
      if (isCancelled()) {
        container.geminiRequests.cancelRequest(request.id, finishIso);
        return true;
      }
      if (res.ok) {
        container.geminiRequests.completeRequest(request.id, JSON.stringify({ result: res.value }), finishIso);
      } else {
        container.geminiRequests.failRequest(request.id, 'REEXTRACT_FAILED', res.error, finishIso);
      }
      return true;
    }

    case 'RETRIEVAL_REEXTRACT_V3': {
      if (!projectId) {
        container.geminiRequests.failRequest(request.id, 'MISSING_PROJECT', 'Project ID is required', container.clock.nowIso());
        return true;
      }
      const res = await reextractProjectToV3(container, projectId, {
        limit: typeof payload.limit === 'number' ? payload.limit : undefined,
        shouldCancel: isCancelled,
        onProgress: (done, total, summary) => reportProgress(done, total, { result: summary }),
      });
      const finishIso = container.clock.nowIso();
      if (isCancelled()) {
        container.geminiRequests.cancelRequest(request.id, finishIso);
        return true;
      }
      if (res.ok) {
        container.geminiRequests.completeRequest(request.id, JSON.stringify({ result: res.value }), finishIso);
      } else {
        container.geminiRequests.failRequest(request.id, 'REEXTRACT_V3_FAILED', res.error, finishIso);
      }
      return true;
    }

    default:
      return false;
  }
}
