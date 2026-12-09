import { NextResponse } from 'next/server';
import {
  getPdfishSettings,
  getProjectMeta,
  resolveProjectId,
  savePdfishSettings,
} from '@/lib/services/pdfish-service';

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const projectId = resolveProjectId(searchParams.get('projectId'));
    const settings = getPdfishSettings(projectId);
    return NextResponse.json({ success: true, ...settings });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Failed to load PDFish config' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      enabled?: boolean;
      baseUrl?: string;
      projectId?: string;
      batchId?: string;
    };
    const projectId = resolveProjectId(body.projectId);
    if (body.projectId && !getProjectMeta(projectId)) {
      return NextResponse.json({ success: false, error: `Project not found (${projectId})` }, { status: 404 });
    }

    const result = savePdfishSettings({
      enabled: body.enabled,
      baseUrl: body.baseUrl,
      projectId,
      batchId: body.batchId,
    });

    if (!result.ok) {
      return NextResponse.json({ success: false, error: result.error }, { status: 400 });
    }

    return NextResponse.json({ success: true, ...result.settings });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Failed to save PDFish config' },
      { status: 500 }
    );
  }
}
