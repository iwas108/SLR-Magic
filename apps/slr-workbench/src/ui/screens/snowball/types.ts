import type { SecondSourceFetchPreviewDto } from '@/domain/snowballing/second-source-types';
import type {
  SnowballAvailableBatchDto,
  SnowballDirection,
  SnowballIterationDto,
  SnowballIterationStatus,
  SnowballLinkDto,
  SnowballPrismaMetrics,
  SnowballSeedSummary,
} from '@/domain/snowballing/types';
import type { ImportFormat } from '@/domain/identification/types';

export interface SnowballWorkbenchData {
  readonly seeds: ReadonlyArray<SnowballSeedSummary>;
  readonly iterations: ReadonlyArray<SnowballIterationDto>;
  readonly links: ReadonlyArray<SnowballLinkDto>;
  readonly prismaMetrics: SnowballPrismaMetrics;
  readonly iterationStatus?: SnowballIterationStatus;
  readonly availableImportBatches?: ReadonlyArray<SnowballAvailableBatchDto>;
  readonly latestSecondSourcePreview?: SecondSourceFetchPreviewDto | null;
}

export interface SnowballImportFormState {
  readonly seedRecordId: string;
  readonly direction: SnowballDirection;
  readonly format: ImportFormat;
  readonly fileName: string;
  readonly fileContent: string;
  readonly notes: string;
}
