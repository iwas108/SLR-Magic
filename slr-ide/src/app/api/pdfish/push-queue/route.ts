import { NextResponse } from 'next/server';
import type { PdfishQueueSyncMode, PdfishScope } from '@/lib/pdfish/pdfish-grouping';
import {
  getProjectMeta,
  pushProjectQueueToPdfish,
  resolveProjectId,
} from '@/lib/services/pdfish-service';

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      projectId?: string;
      uniqueFolderId?: string;
      syncMode?: PdfishQueueSyncMode;
      scope?: PdfishScope;
      baseUrl?: string;
    };

    const projectId = resolveProjectId(body.projectId);
    if (!projectId) {
      return NextResponse.json({ success: false, error: 'projectId is required' }, { status: 400 });
    }
    if (!getProjectMeta(projectId)) {
      return NextResponse.json({ success: false, error: `Project not found (${projectId})` }, { status: 404 });
    }

    const syncMode: PdfishQueueSyncMode = body.syncMode === 'merge' ? 'merge' : 'replace_sought';
    const scope: PdfishScope = body.scope === 'missing' ? 'missing' : 'stage1_included';

    const { outcome, exportableCount, missingDoiPendingCount } = await pushProjectQueueToPdfish({
      projectId,
      uniqueFolderId: body.uniqueFolderId ?? '',
      syncMode,
      scope,
      baseUrl: body.baseUrl,
    });

    if (outcome.status !== 'SUCCESS') {
      const status = outcome.httpStatus === 409 ? 409 : outcome.httpStatus === 400 ? 400 : 502;
      return NextResponse.json(
        {
          success: false,
          error: outcome.reason || 'Failed to push queue to PDFish',
          exportableCount,
          missingDoiPendingCount,
        },
        { status }
      );
    }

    return NextResponse.json({
      success: true,
      ...outcome,
      exportableCount,
      missingDoiPendingCount,
    });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Failed to push queue to PDFish' },
      { status: 500 }
    );
  }
}
