import { NextResponse } from 'next/server';
import { validatePdfishBaseUrl, type PdfishRecordSummary } from '@/lib/pdfish/pdfish-grouping';
import { pdfishClient } from '@/lib/services/pdfish-client';
import {
  getPdfishSettings,
  getProjectMeta,
  importSinglePaperFromPdfish,
  resolveProjectId,
} from '@/lib/services/pdfish-service';

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      projectId?: string;
      batchId?: string | null;
      baseUrl?: string;
      paperIds?: string[];
      overwrite?: boolean;
    };

    const projectId = resolveProjectId(body.projectId);
    if (!projectId) {
      return NextResponse.json({ success: false, error: 'projectId is required' }, { status: 400 });
    }
    if (!getProjectMeta(projectId)) {
      return NextResponse.json({ success: false, error: `Project not found (${projectId})` }, { status: 404 });
    }

    const paperIds = Array.isArray(body.paperIds)
      ? Array.from(new Set(body.paperIds.map((id) => String(id).trim()).filter(Boolean)))
      : [];
    if (paperIds.length === 0) {
      return NextResponse.json({ success: false, error: 'paperIds array is required' }, { status: 400 });
    }

    const settings = getPdfishSettings(projectId);
    const urlCheck = validatePdfishBaseUrl(body.baseUrl?.trim() || settings.baseUrl);
    if (!urlCheck.ok) {
      return NextResponse.json({ success: false, error: urlCheck.error }, { status: 400 });
    }
    const baseUrl = urlCheck.url;
    const effectiveBatchId = (body.batchId ?? settings.batchId).trim() || null;

    let metadataByRecordId: Readonly<Record<string, PdfishRecordSummary>> = {};
    const bulk = await pdfishClient.queryRecords({
      baseUrl,
      recordIds: paperIds,
      batchId: effectiveBatchId,
    });
    if (bulk.status === 'SUCCESS') {
      metadataByRecordId = bulk.records;
    }

    const encoder = new TextEncoder();
    let cancelled = false;
    const abortHandler = () => {
      cancelled = true;
    };
    request.signal.addEventListener('abort', abortHandler);

    const stream = new ReadableStream({
      async start(controller) {
        const pushEvent = (payload: Record<string, unknown>) => {
          try {
            controller.enqueue(encoder.encode(JSON.stringify(payload) + '\n'));
          } catch {
            // Stream closed by client
          }
        };

        let importedCount = 0;
        let skippedCount = 0;
        let errorCount = 0;
        const errors: Array<{ paperId: string; reason: string }> = [];

        try {
          pushEvent({ event: 'start', total: paperIds.length });

          for (let i = 0; i < paperIds.length; i++) {
            if (cancelled || request.signal.aborted) break;

            const paperId = paperIds[i]!;
            const meta = metadataByRecordId[paperId];

            if (meta && !meta.isValid) {
              const reason = meta.validityReason || 'Record is not eligible for PDF download in PDFish.';
              errorCount += 1;
              errors.push({ paperId, reason });
              pushEvent({
                event: 'progress',
                current: i + 1,
                total: paperIds.length,
                paperId,
                status: 'error',
                importedCount,
                skippedCount,
                errorCount,
                error: reason,
              });
              continue;
            }

            const res = await importSinglePaperFromPdfish({
              projectId,
              paperId,
              batchId: effectiveBatchId,
              baseUrl,
              overwrite: body.overwrite === true,
              expectedSha256: meta?.isValid ? (meta.sha256 ?? null) : null,
              retrievalStatus: meta?.isValid ? (meta.retrievalStatus ?? null) : null,
            });

            if (res.status === 'imported') importedCount += 1;
            else if (res.status === 'skipped') skippedCount += 1;
            else {
              errorCount += 1;
              errors.push({ paperId, reason: res.error || 'Import failed' });
            }

            pushEvent({
              event: 'progress',
              current: i + 1,
              total: paperIds.length,
              paperId,
              status: res.status,
              localStatus: res.localStatus,
              importedCount,
              skippedCount,
              errorCount,
              error: res.error,
            });
          }

          pushEvent({
            event: 'complete',
            cancelled: cancelled || request.signal.aborted,
            importedCount,
            skippedCount,
            errorCount,
            errors,
          });
        } finally {
          request.signal.removeEventListener('abort', abortHandler);
          try {
            controller.close();
          } catch {
            // Stream already closed
          }
        }
      },
      cancel() {
        cancelled = true;
        request.signal.removeEventListener('abort', abortHandler);
      },
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'application/x-ndjson',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      },
    });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'PDFish import failed' },
      { status: 500 }
    );
  }
}
