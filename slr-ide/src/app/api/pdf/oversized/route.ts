import { NextResponse } from 'next/server';
import { getProjectMeta, resolveProjectId } from '@/lib/services/pdfish-service';
import { listOversizedProjectPapers } from '@/lib/services/oversized-pdf-service';

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const projectId = resolveProjectId(searchParams.get('projectId'));
    if (!projectId) {
      return NextResponse.json({ success: false, error: 'projectId is required' }, { status: 400 });
    }
    if (!getProjectMeta(projectId)) {
      return NextResponse.json({ success: false, error: `Project not found (${projectId})` }, { status: 404 });
    }

    const result = await listOversizedProjectPapers(projectId);
    return NextResponse.json({ success: true, ...result });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Failed to list oversized PDFs' },
      { status: 500 }
    );
  }
}
