import { NextResponse } from 'next/server';
import { validatePdfishBaseUrl } from '@/lib/pdfish/pdfish-grouping';
import { pdfishClient } from '@/lib/services/pdfish-client';
import { getPdfishSettings } from '@/lib/services/pdfish-service';

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as { baseUrl?: string };
    const stored = getPdfishSettings();
    const rawUrl = (body.baseUrl ?? stored.baseUrl ?? '').trim();
    const validated = validatePdfishBaseUrl(rawUrl);
    if (!validated.ok) {
      return NextResponse.json({ ok: false, message: validated.error }, { status: 400 });
    }

    const outcome = await pdfishClient.testConnection(validated.url);
    return NextResponse.json(outcome, { status: outcome.ok ? 200 : 502 });
  } catch (err) {
    return NextResponse.json(
      { ok: false, message: err instanceof Error ? err.message : 'Connection test failed' },
      { status: 500 }
    );
  }
}
