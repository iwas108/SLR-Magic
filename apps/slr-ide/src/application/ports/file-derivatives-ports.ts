import type {
  DerivativeMethod,
  DerivativeStatus,
  DerivativeValidationResult,
  DownsampleLadderRungId,
  FileDerivativeRecord,
  ReplacedImageTelemetry,
} from '@/domain/fulltext/pdf-optimization';

export interface ImageOptimizationStats {
  readonly totalImages: number;
  readonly downsampledImages: number;
  readonly lineArtKeptLossless: number;
  readonly textTableFloored150Dpi: number;
  readonly skippedImages: number;
  readonly replacedImages: readonly ReplacedImageTelemetry[];
}

export interface OptimizeOversizedPdfInput {
  readonly originalPath: string;
  readonly derivedDir: string;
  readonly originalFileId: string;
  readonly originalTextPages?: ReadonlyArray<{ readonly pageNumber: number; readonly textRaw: string }>;
  readonly extractPagesFn?: (filePath: string) => Promise<{
    readonly extractionFailed?: boolean;
    readonly pages: ReadonlyArray<{ readonly pageNumber: number; readonly textRaw: string }>;
  }>;
}

export interface OptimizeOversizedPdfOutput {
  readonly status: Extract<DerivativeStatus, 'PENDING_CONFIRMATION' | 'FAILED_VALIDATION' | 'FLOOR_EXHAUSTED'>;
  readonly method: Exclude<DerivativeMethod, 'WRONG_FILE_CHECK'>;
  readonly ladderRung: DownsampleLadderRungId;
  readonly derivedPath: string | null;
  readonly derivedSha256: string | null;
  readonly derivedSizeBytes: number | null;
  readonly validation: DerivativeValidationResult;
  readonly imageStats: ImageOptimizationStats;
  readonly toolVersions: Record<string, string>;
}

export type OversizedPdfOptimizerFn = (input: OptimizeOversizedPdfInput) => Promise<OptimizeOversizedPdfOutput>;

export interface FileDerivativesRepositoryPort {
  insertDerivative(projectId: string, record: FileDerivativeRecord): void;
  findDerivativeById(projectId: string, derivativeId: string): FileDerivativeRecord | null;
  findLatestDerivativeForFile(projectId: string, originalFileId: string): FileDerivativeRecord | null;
  findConfirmedDerivativeForFile(
    projectId: string,
    originalFileId: string,
    originalSha256: string
  ): FileDerivativeRecord | null;
  listDerivativesByProject(projectId: string): FileDerivativeRecord[];
  updateDerivativeConfirmation(
    projectId: string,
    derivativeId: string,
    params: {
      readonly status: 'CONFIRMED' | 'REJECTED';
      readonly confirmedBy: string | null;
      readonly confirmedAt: string | null;
      readonly rejectionReason: string | null;
    }
  ): void;
}
