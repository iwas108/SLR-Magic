import type { ReportingExportSnapshot } from '@/application/ports/reporting-ports';
import type { ReportExportCountsDto } from '@/domain/reporting/types';
import type { AnatomyTemplate } from '@/domain/visual/template-schema';
import type { TemplateValidationReport } from '@/domain/visual/template-validate';
import type { JourneyBatchCacheEntry } from './record-journey-cache';
import type { PrismaDiagramResult } from './reporting-read-cache';
import type { ReportsSummaryDto } from './reporting-summary-use-case';
import type { ReviewExplorerExportResult } from './review-explorer-use-case';
import type { TwinAnatomyResponseDto, VisualTemplateSummaryDto } from './twin-anatomy-use-case';
import type { ValidationWorkbenchDto } from './validation-dto';

export interface CachedParsedTemplateEntry {
  readonly fileName: string;
  readonly sha256: string;
  readonly template: AnatomyTemplate | null;
  readonly parseError: string | null;
  readonly validation: TemplateValidationReport | null;
}

export interface TemplateEvalCacheEntry {
  readonly entries: readonly CachedParsedTemplateEntry[];
  readonly summaries: readonly VisualTemplateSummaryDto[];
}

export interface PerfCacheRegistry {
  readonly snapshotCache: Map<string, ReportingExportSnapshot>;
  readonly lightSnapshotCache: Map<string, ReportingExportSnapshot>;
  readonly prismaDiagramCache: Map<string, PrismaDiagramResult>;
  readonly validationCache: Map<string, ValidationWorkbenchDto>;
  readonly summaryCache: Map<string, ReportsSummaryDto>;
  readonly exportCountsCache: Map<string, ReportExportCountsDto>;
  readonly journeyBatchCache: Map<string, JourneyBatchCacheEntry>;
  readonly anatomyCache: Map<string, TwinAnatomyResponseDto>;
  readonly reviewExplorerCache: Map<string, ReviewExplorerExportResult>;
  readonly templateEvalCache: Map<string, TemplateEvalCacheEntry>;
}

const globalForPerf = globalThis as unknown as {
  __slrPerfCaches?: PerfCacheRegistry;
};

export function getPerfCacheRegistry(): PerfCacheRegistry {
  if (!globalForPerf.__slrPerfCaches) {
    globalForPerf.__slrPerfCaches = {
      snapshotCache: new Map(),
      lightSnapshotCache: new Map(),
      prismaDiagramCache: new Map(),
      validationCache: new Map(),
      summaryCache: new Map(),
      exportCountsCache: new Map(),
      journeyBatchCache: new Map(),
      anatomyCache: new Map(),
      reviewExplorerCache: new Map(),
      templateEvalCache: new Map(),
    };
  }
  return globalForPerf.__slrPerfCaches;
}

export function clearAllPerfCaches(): void {
  const reg = getPerfCacheRegistry();
  reg.snapshotCache.clear();
  reg.lightSnapshotCache.clear();
  reg.prismaDiagramCache.clear();
  reg.validationCache.clear();
  reg.summaryCache.clear();
  reg.exportCountsCache.clear();
  reg.journeyBatchCache.clear();
  reg.anatomyCache.clear();
  reg.reviewExplorerCache.clear();
  reg.templateEvalCache.clear();
}
