import { NextResponse } from 'next/server';
import type { PdfishScope } from '@/lib/pdfish/pdfish-grouping';
import { buildProjectQueueCsv, getProjectMeta, resolveProjectId } from '@/lib/services/pdfish-service';

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const projectId = resolveProjectId(searchParams.get('projectId'));
    if (!projectId) {
      return NextResponse.json({ error: 'projectId is required' }, { status: 400 });
    }
    if (!getProjectMeta(projectId)) {
      return NextResponse.json({ error: `Project not found (${projectId})` }, { status: 404 });
    }

    const rawScope = searchParams.get('scope');
    const scope: PdfishScope = rawScope === 'missing' ? 'missing' : 'stage1_included';
    const built = buildProjectQueueCsv(projectId, scope);

    return new Response(built.csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${built.fileName}"`,
        'X-Exportable-Count': String(built.exportableCount),
        'X-Missing-Doi-Count': String(built.missingDoiPendingCount),
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to export PDFish queue CSV' },
      { status: 500 }
    );
  }
}
