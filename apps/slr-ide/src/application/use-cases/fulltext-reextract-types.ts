import type { FulltextRepositoryPort } from '../ports/fulltext-ports';
import type { AuditEventRepositoryPort } from '@/application/ports';

export interface FulltextReextractDeps {
  readonly fulltexts: FulltextRepositoryPort;
  readonly auditEvents?: AuditEventRepositoryPort;
  readonly extractPdfPages?: (
    absPath: string
  ) => Promise<{ pages: ReadonlyArray<{ pageNumber: number; textRaw: string }> }>;
}

export interface ReextractV2PreviewDto {
  readonly totalAttachedFiles: number;
  readonly filesNeedingV2: number;
  readonly filesAlreadyV2: number;
  readonly needingV2Files?: ReadonlyArray<{
    readonly fileId: string;
    readonly recordId: string;
    readonly fileName: string;
  }>;
}

export interface ReextractV2FileTokenReport {
  readonly fileId: string;
  readonly fileName: string;
  readonly v1TokenCount: number;
  readonly v2TokenCount: number;
  readonly longTokenCount: number;
  readonly isOutlier: boolean;
  readonly outlierReasons: ReadonlyArray<string>;
}

export type ReextractV2FailureReason = 'missing on disk' | 'no text layer' | 'extraction error';

export interface ReextractV2FailureItem {
  readonly fileId: string;
  readonly recordId: string;
  readonly fileName: string;
  readonly reason: ReextractV2FailureReason;
}

export interface ReextractV2ResultDto {
  readonly totalFiles: number;
  readonly processedCount: number;
  readonly reextractedCount: number;
  readonly skippedCount: number;
  readonly failedCount: number;
  readonly failures: ReadonlyArray<ReextractV2FailureItem>;
  readonly fileReports: ReadonlyArray<ReextractV2FileTokenReport>;
  readonly outliers: ReadonlyArray<ReextractV2FileTokenReport>;
}

export function computeTextTokenStats(
  pages: ReadonlyArray<{ readonly textRaw: string }>
): { readonly wordTokenCount: number; readonly longTokenCount: number } {
  const joined = pages
    .map((p) => p.textRaw)
    .join('\n')
    .replace(/(\p{L})-\r?\n\s*(\p{Ll})/gu, '$1$2');
  const wordTokens = joined.match(/[\p{L}\p{N}]+/gu) ?? [];
  const letterTokens = joined.match(/\p{L}+/gu) ?? [];
  let longTokenCount = 0;
  for (const t of letterTokens) {
    if (t.length > 20) longTokenCount += 1;
  }
  return { wordTokenCount: wordTokens.length, longTokenCount };
}

export function buildFileTokenReport(
  fileId: string,
  fileName: string,
  v1Pages: ReadonlyArray<{ readonly textRaw: string }>,
  v2Pages: ReadonlyArray<{ readonly textRaw: string }>
): ReextractV2FileTokenReport {
  const v1Stats = computeTextTokenStats(v1Pages);
  const v2Stats = computeTextTokenStats(v2Pages);
  const outlierReasons: string[] = [];
  if (
    v1Stats.wordTokenCount > 0 &&
    (v1Stats.wordTokenCount - v2Stats.wordTokenCount) / v1Stats.wordTokenCount > 0.05
  ) {
    outlierReasons.push('fewer_tokens_gt_5pct');
  }
  if (v2Stats.longTokenCount > 3) {
    outlierReasons.push('long_tokens_gt_3');
  }
  return {
    fileId,
    fileName,
    v1TokenCount: v1Stats.wordTokenCount,
    v2TokenCount: v2Stats.wordTokenCount,
    longTokenCount: v2Stats.longTokenCount,
    isOutlier: outlierReasons.length > 0,
    outlierReasons,
  };
}
