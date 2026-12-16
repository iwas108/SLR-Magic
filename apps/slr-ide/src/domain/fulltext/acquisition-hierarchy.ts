import {
  PDFISH_MAX_FILE_SIZE_MB,
  PDFISH_MAX_TOTAL_MULTIPLIER,
  type PdfishConfig,
} from '@slr-magic/contracts';
import { err, ok, type Result } from '../shared/result';

export type AcquisitionTier = 'OFFICIAL_OA' | 'LOCAL_PDF' | 'EXTERNAL_PDFISH';
export type OaProviderName = 'UNPAYWALL' | 'OPENALEX_OA' | 'EUROPE_PMC' | 'ARXIV';

const BYTES_PER_MIB = 1024 * 1024;

export function resolveOversizedPdfMaxBytes(maxPdfSizeMb?: number): number {
  const effectiveMb =
    typeof maxPdfSizeMb === 'number' && Number.isFinite(maxPdfSizeMb)
      ? Math.min(Math.max(1, Math.round(maxPdfSizeMb)), PDFISH_MAX_FILE_SIZE_MB)
      : 50;
  return effectiveMb * BYTES_PER_MIB;
}

export function assertPdfishEnabled(config: PdfishConfig): Result<PdfishConfig> {
  if (!config.enabled) {
    return err(
      'VALIDATION_ERROR',
      'External PDFish connector is disabled by default. Opt in per project or settings before querying PDFish.'
    );
  }
  if (!config.baseUrl || !config.baseUrl.trim()) {
    return err(
      'VALIDATION_ERROR',
      'External PDFish connector requires a valid baseUrl when enabled.'
    );
  }
  return ok(config);
}

export function assertWithinPdfishBatchCap(
  totalBytes: number,
  maxFileSizeMb: number,
  multiplier: number = PDFISH_MAX_TOTAL_MULTIPLIER
): Result<void> {
  const clampedMb = Math.min(Math.max(1, maxFileSizeMb), PDFISH_MAX_FILE_SIZE_MB);
  const clampedMult = Math.min(Math.max(1, multiplier), PDFISH_MAX_TOTAL_MULTIPLIER);
  const maxBatchBytes = clampedMb * clampedMult * BYTES_PER_MIB;
  if (totalBytes > maxBatchBytes) {
    return err(
      'VALIDATION_ERROR',
      `External PDFish batch size (${totalBytes} B) exceeds safety cap of ${clampedMb * clampedMult} MiB.`
    );
  }
  return ok(undefined);
}

export function planAcquisitionOrder(options: {
  readonly hasDoi: boolean;
  readonly hasLocalPdf: boolean;
  readonly pdfishConfig: PdfishConfig;
}): readonly AcquisitionTier[] {
  const tiers: AcquisitionTier[] = [];
  if (options.hasDoi) {
    tiers.push('OFFICIAL_OA');
  }
  if (options.hasLocalPdf || !options.hasDoi) {
    tiers.push('LOCAL_PDF');
  }
  if (options.pdfishConfig.enabled && Boolean(options.pdfishConfig.baseUrl)) {
    tiers.push('EXTERNAL_PDFISH');
  }
  return tiers;
}
