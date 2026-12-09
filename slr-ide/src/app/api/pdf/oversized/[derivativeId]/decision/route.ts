import { NextResponse } from 'next/server';
import { getProjectMeta, resolveProjectId } from '@/lib/services/pdfish-service';
import { decideOversizedPdfDerivative } from '@/lib/services/oversized-pdf-service';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ derivativeId: string }> }
) {
  try {
    const { derivativeId } = await params;
    const body = (await request.json().catch(() => ({}))) as {
      projectId?: string;
      action?: string;
      confirmedBy?: string;
      rejectionReason?: string;
    };

    const projectId = resolveProjectId(body.projectId);
    if (!projectId) {
      return NextResponse.json({ success: false, error: 'projectId is required' }, { status: 400 });
    }
    if (!getProjectMeta(projectId)) {
      return NextResponse.json({ success: false, error: `Project not found (${projectId})` }, { status: 404 });
    }

    const action = body.action === 'CONFIRM' || body.action === 'REJECT' ? body.action : null;
    if (!action) {
      return NextResponse.json({ success: false, error: "action must be 'CONFIRM' or 'REJECT'" }, { status: 400 });
    }

    const res = decideOversizedPdfDerivative({
      projectId,
      derivativeId,
      action,
      confirmedBy: body.confirmedBy,
      rejectionReason: body.rejectionReason,
    });

    if (!res.ok) {
      return NextResponse.json({ success: false, error: res.error }, { status: res.status });
    }

    return NextResponse.json({ success: true, derivative: res.derivative });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Failed to update derivative decision' },
      { status: 500 }
    );
  }
}
