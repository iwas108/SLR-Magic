import { NextResponse } from 'next/server';
import type { PdfishScope } from '@/lib/pdfish/pdfish-grouping';
import {
  getProjectMeta,
  queryProjectPdfishCandidates,
  resolveProjectId,
} from '@/lib/services/pdfish-service';

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      projectId?: string;
      batchId?: string | null;
      baseUrl?: string;
      paperIds?: string[];
      scope?: PdfishScope;
    };

    const projectId = resolveProjectId(body.projectId);
    if (!projectId) {
      return NextResponse.json({ success: false, error: 'projectId is required' }, { status: 400 });
    }
    if (!getProjectMeta(projectId)) {
      return NextResponse.json({ success: false, error: `Project not found (${projectId})` }, { status: 404 });
    }

    const result = await queryProjectPdfishCandidates({
      projectId,
      batchId: body.batchId,
      baseUrl: body.baseUrl,
      paperIds: Array.isArray(body.paperIds) ? body.paperIds : undefined,
      scope: body.scope === 'missing' || body.scope === 'stage1_included' ? body.scope : undefined,
    });

    if (!result.ok) {
      return NextResponse.json(
        { success: false, error: result.error },
        { status: result.httpStatus ?? 502 }
      );
    }

    return NextResponse.json({
      success: true,
      baseUrl: result.baseUrl,
      batchId: result.batchId,
      scope: result.scope,
      totalScoped: result.totalScoped,
      summary: result.summary,
      recordsMeta: result.recordsMeta,
    });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Failed to query PDFish' },
      { status: 500 }
    );
  }
}
