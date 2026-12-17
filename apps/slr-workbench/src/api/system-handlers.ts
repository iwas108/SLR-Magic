import { z } from 'zod';
import { getDefaultContainer } from '@/infra/container';
import { ensureAutoManagedWorkerStarted } from '@/infra/worker/auto-worker';
import {
  getSystemStatus,
  updateSystemSettings,
} from '@/application/use-cases/system-use-cases';
import { enqueueOrRunViaWorker } from './worker-request-bridge';

const UpdateSettingsSchema = z.object({
  theme: z.enum(['light', 'dark']).optional(),
  unpaywallEnabled: z.boolean().optional(),
  unpaywallEmail: z.string().optional(),
  pdfishEnabled: z.boolean().optional(),
  pdfishBaseUrl: z.string().optional(),
  automaticBackups: z
    .enum(['OFF', 'ONCE_PER_DAY', 'EVERY_PRODUCTION_RUN'])
    .optional(),
  maxPdfSizeMb: z.number().min(5).max(500).optional(),
});

export async function handleGetSystemStatus(): Promise<Response> {
  const container = await getDefaultContainer();
  ensureAutoManagedWorkerStarted(container);
  return Response.json(getSystemStatus(container));
}

export async function handleUpdateSystemSettings(
  request: Request
): Promise<Response> {
  const raw: unknown = await request.json().catch(() => null);
  if (raw && typeof raw === 'object' && (raw as Record<string, unknown>).action === 'test_pdfish') {
    const container = await getDefaultContainer();
    const testUrl = typeof (raw as Record<string, unknown>).baseUrl === 'string'
      ? ((raw as Record<string, unknown>).baseUrl as string)
      : undefined;
    const isAsync = (raw as Record<string, unknown>).async === true;
    return enqueueOrRunViaWorker(container, {
      projectId: null,
      kind: 'RETRIEVAL_TEST_PDFISH',
      payload: { baseUrl: testUrl },
      isAsync,
    });
  }

  const parsed = UpdateSettingsSchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json(
      { error: 'Invalid system settings payload.' },
      { status: 400 }
    );
  }

  const container = await getDefaultContainer();
  updateSystemSettings(container, parsed.data);
  return Response.json(getSystemStatus(container));
}
