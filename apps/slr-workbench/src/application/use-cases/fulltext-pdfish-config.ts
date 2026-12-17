import { assertPdfishEnabled } from '@/domain/fulltext/acquisition-hierarchy';
import { validatePdfishBaseUrl } from '@/domain/fulltext/pdfish-grouping';
import { err, ok, type Result } from '@/domain/shared/result';
import type { FulltextUseCaseDeps, PdfishConfigDto } from './fulltext-dto';

const PDFISH_CONFIG_KEY = 'pdfish_config';

export const DEFAULT_PDFISH_CONFIG: PdfishConfigDto = {
  enabled: false,
  baseUrl: 'http://localhost:5000',
};

export function getPdfishConfig(deps: Pick<FulltextUseCaseDeps, 'appSettings'>): PdfishConfigDto {
  const stored = deps.appSettings.get<Partial<PdfishConfigDto>>(PDFISH_CONFIG_KEY);
  return {
    enabled: typeof stored?.enabled === 'boolean' ? stored.enabled : DEFAULT_PDFISH_CONFIG.enabled,
    baseUrl: typeof stored?.baseUrl === 'string' && stored.baseUrl.trim() ? stored.baseUrl.trim() : DEFAULT_PDFISH_CONFIG.baseUrl,
    batchId: stored?.batchId,
  };
}

export function resolveEffectivePdfishConfig(
  deps: Pick<FulltextUseCaseDeps, 'projects' | 'appSettings'>,
  projectId: string,
  overrideBaseUrl?: string
): Result<{ readonly enabled: true; readonly baseUrl: string; readonly batchId?: string }> {
  const project = deps.projects.findById(projectId);
  if (!project) {
    return err('NOT_FOUND', `Project not found (${projectId}).`);
  }
  const cfg = getPdfishConfig(deps);
  const enabled = Boolean(project.pdfishConfig?.enabled || cfg.enabled);
  const rawUrl = overrideBaseUrl ? overrideBaseUrl.trim() : (project.pdfishConfig?.baseUrl || cfg.baseUrl);
  const enabledRes = assertPdfishEnabled({
    enabled,
    baseUrl: rawUrl,
    maxFileSizeMb: project.pdfishConfig?.maxFileSizeMb ?? 50,
    maxTotalMultiplier: project.pdfishConfig?.maxTotalMultiplier ?? 2,
    timeoutMs: project.pdfishConfig?.timeoutMs ?? 60_000,
  });
  if (!enabledRes.ok) {
    return enabledRes;
  }
  const urlRes = validatePdfishBaseUrl(rawUrl);
  if (!urlRes.ok) {
    return err('VALIDATION_ERROR', urlRes.error);
  }
  return ok({ enabled: true, baseUrl: urlRes.url, batchId: cfg.batchId });
}

export function updatePdfishConfig(
  deps: FulltextUseCaseDeps,
  input: Partial<PdfishConfigDto>
): Result<PdfishConfigDto> {
  const current = getPdfishConfig(deps);
  const baseUrlVal = input.baseUrl !== undefined ? input.baseUrl.trim() : current.baseUrl;
  const urlRes = validatePdfishBaseUrl(baseUrlVal);
  if (!urlRes.ok) return err('VALIDATION_ERROR', urlRes.error);

  const config: PdfishConfigDto = {
    enabled: typeof input.enabled === 'boolean' ? input.enabled : current.enabled,
    baseUrl: urlRes.url,
    batchId: input.batchId !== undefined ? (input.batchId ? input.batchId.trim() : undefined) : current.batchId,
  };

  deps.appSettings.set(PDFISH_CONFIG_KEY, config, deps.clock.nowIso());
  return ok(config);
}

export async function testPdfishConnection(
  deps: FulltextUseCaseDeps,
  baseUrl?: string
): Promise<Result<{ ok: boolean; message: string; version?: string }>> {
  const cfg = getPdfishConfig(deps);
  const targetUrl = baseUrl ? baseUrl.trim() : cfg.baseUrl;
  const valRes = validatePdfishBaseUrl(targetUrl);
  if (!valRes.ok) return err('VALIDATION_ERROR', valRes.error);

  if (!deps.pdfishClient) {
    return err('CONFLICT', 'PDFish client is not configured.');
  }

  try {
    const outcome = await deps.pdfishClient.testConnection(valRes.url);
    return ok(outcome);
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Connection failed';
    return ok({ ok: false, message: msg });
  }
}
