import { NextResponse } from 'next/server';
import { getProjectMeta, resolveProjectId } from '@/lib/services/pdfish-service';
import { prepareOversizedPdfDerivative } from '@/lib/services/oversized-pdf-service';

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      projectId?: string;
      paperId?: string;
      allowWrongFileOverride?: boolean;
    };

    const projectId = resolveProjectId(body.projectId);
    if (!projectId) {
      return NextResponse.json({ success: false, error: 'projectId is required' }, { status: 400 });
    }
    if (!getProjectMeta(projectId)) {
      return NextResponse.json({ success: false, error: `Project not found (${projectId})` }, { status: 404 });
    }
    if (!body.paperId || !String(body.paperId).trim()) {
      return NextResponse.json({ success: false, error: 'paperId is required' }, { status: 400 });
    }

    const res = await prepareOversizedPdfDerivative({
      projectId,
      paperId: String(body.paperId).trim(),
      allowWrongFileOverride: body.allowWrongFileOverride === true,
    });

    if (!res.ok) {
      return NextResponse.json({ success: false, error: res.error }, { status: res.status });
    }

    return NextResponse.json({
      success: true,
      derivative: res.derivative,
      limits: res.limits,
    });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Failed to prepare oversized PDF derivative' },
      { status: 500 }
    );
  }
}
