import type { PdfTextItemLike } from './pdf-geometry-join';
export {
  formatPageTaggedDocumentV3,
  verifyProposalQuotesAgainstPages,
  type QuoteGroundingVerificationSummary,
} from './quote-grounding-v3';

export const V3_EXTRACTOR_VERSION = 3;

export interface ExtractedTableBlock {
  readonly startRow: number;
  readonly rows: readonly (readonly string[])[];
}

export interface PdfPageLayoutV3Result {
  readonly text: string;
  readonly columns: 1 | 2;
  readonly tables: readonly ExtractedTableBlock[];
  readonly charCount: number;
}

interface BoxItem {
  readonly str: string;
  readonly x: number;
  readonly y: number;
  readonly right: number;
  readonly width: number;
  readonly fontHeight: number;
}

function toBoxItem(it: PdfTextItemLike): BoxItem | null {
  if (!it || typeof it.str !== 'string') return null;
  const trimmed = it.str.trim();
  if (!trimmed) return null;
  const tr = it.transform ?? [1, 0, 0, 1, 0, 0];
  const x = typeof tr[4] === 'number' && Number.isFinite(tr[4]) ? tr[4] : 0; // invariant-ok: coord fallback
  const y = typeof tr[5] === 'number' && Number.isFinite(tr[5]) ? tr[5] : 0; // invariant-ok: coord fallback
  const width =
    typeof it.width === 'number' && Number.isFinite(it.width) && it.width > 0
      ? it.width
      : trimmed.length * 5;
  const rawHeight =
    typeof it.height === 'number' && Number.isFinite(it.height) && it.height > 0
      ? it.height
      : Math.abs(typeof tr[3] === 'number' && Number.isFinite(tr[3]) ? tr[3] : 10);
  const fontHeight = rawHeight > 0 ? rawHeight : 10;
  return { str: it.str, x, y, right: x + width, width, fontHeight };
}

function inferPageWidth(items: readonly BoxItem[], explicitWidth?: number): number {
  if (typeof explicitWidth === 'number' && Number.isFinite(explicitWidth) && explicitWidth > 0) {
    return explicitWidth;
  }
  let maxRight = 0;
  for (const it of items) {
    if (it.right > maxRight) maxRight = it.right;
  }
  return maxRight > 0 ? maxRight : 612;
}

function detectTwoColumnGutter(
  items: readonly BoxItem[],
  pageWidth: number
): { readonly gutterX: number; readonly left: BoxItem[]; readonly right: BoxItem[]; readonly wide: BoxItem[] } | null {
  const narrow = items.filter((it) => it.width < 0.52 * pageWidth);
  const wide = items.filter((it) => it.width >= 0.52 * pageWidth);
  if (narrow.length < 6) return null;

  let bestGutter: number | null = null;
  let bestScore = -1;
  const minClearGap = 0.02 * pageWidth;

  for (let frac = 0.35; frac <= 0.651; frac += 0.02) {
    const gx = frac * pageWidth;
    let leftCount = 0;
    let rightCount = 0;
    let straddleCount = 0;

    for (const it of narrow) {
      if (it.right <= gx - minClearGap) {
        leftCount += 1;
      } else if (it.x >= gx + minClearGap) {
        rightCount += 1;
      } else {
        straddleCount += 1;
      }
    }

    if (leftCount >= 3 && rightCount >= 3 && straddleCount < 0.25 * narrow.length) {
      const score = Math.min(leftCount, rightCount) * 2 - straddleCount;
      if (score > bestScore) {
        bestScore = score;
        bestGutter = gx;
      }
    }
  }

  if (bestGutter === null) return null;
  const left: BoxItem[] = [];
  const right: BoxItem[] = [];
  const remainingWide = [...wide];

  for (const it of narrow) {
    if (it.right <= bestGutter - minClearGap) {
      left.push(it);
    } else if (it.x >= bestGutter + minClearGap) {
      right.push(it);
    } else {
      remainingWide.push(it);
    }
  }

  return { gutterX: bestGutter, left, right, wide: remainingWide };
}

function groupIntoVisualLines(items: readonly BoxItem[]): BoxItem[][] {
  if (items.length === 0) return [];
  const sorted = [...items].sort((a, b) => (b.y !== a.y ? b.y - a.y : a.x - b.x));
  const lines: BoxItem[][] = [];

  for (const it of sorted) {
    const lastLine = lines[lines.length - 1];
    if (!lastLine) {
      lines.push([it]);
      continue;
    }
    const refY = lastLine[0]!.y;
    const refH = lastLine[0]!.fontHeight;
    if (Math.abs(it.y - refY) < 0.5 * refH) {
      lastLine.push(it);
    } else {
      lines.push([it]);
    }
  }

  for (const line of lines) {
    line.sort((a, b) => a.x - b.x);
  }
  return lines;
}

function segmentLine(line: readonly BoxItem[]): {
  readonly cells: string[];
  readonly proseText: string;
} {
  if (line.length === 0) return { cells: [], proseText: '' };
  const cells: string[] = [];
  let currentCell = line[0]!.str.trim();
  let proseText = line[0]!.str;
  let prev = line[0]!;

  for (let i = 1; i < line.length; i += 1) {
    const curr = line[i]!;
    const gap = curr.x - prev.right;
    const refH = Math.max(prev.fontHeight, curr.fontHeight);

    if (gap >= 1.8 * refH) {
      if (currentCell) cells.push(currentCell);
      currentCell = curr.str.trim();
      proseText += ` ${curr.str.trim()}`;
    } else {
      const needsSpace =
        !prev.str.endsWith(' ') && !curr.str.startsWith(' ') && gap > 0.2 * refH;
      const sep = needsSpace ? ' ' : '';
      currentCell += sep + curr.str.trim();
      proseText += sep + curr.str;
    }
    prev = curr;
  }
  if (currentCell) cells.push(currentCell);

  return { cells, proseText: proseText.trim() };
}

function formatRegionLines(items: readonly BoxItem[]): {
  readonly lines: string[];
  readonly tables: ExtractedTableBlock[];
} {
  const visualLines = groupIntoVisualLines(items);
  const segmented = visualLines.map(segmentLine);
  const outLines: string[] = [];
  const tables: ExtractedTableBlock[] = [];

  let i = 0;
  while (i < segmented.length) {
    if (segmented[i]!.cells.length >= 3) {
      let end = i;
      while (end < segmented.length && segmented[end]!.cells.length >= 3) {
        end += 1;
      }
      if (end - i >= 2) {
        const rows = segmented.slice(i, end).map((s) => s.cells);
        tables.push({ startRow: outLines.length, rows });
        for (const r of rows) {
          outLines.push(r.join(' | '));
        }
        i = end;
        continue;
      }
    }
    const prose = segmented[i]!.proseText;
    if (prose) outLines.push(prose);
    i += 1;
  }

  return { lines: outLines, tables };
}

/**
 * Reconstructs reading order for 1-column and 2-column academic PDFs and formats
 * aligned tabular rows as `col1 | col2 | col3`.
 */
export function joinPdfTextItemsV3(
  rawItems: readonly PdfTextItemLike[],
  options?: { readonly pageWidth?: number }
): PdfPageLayoutV3Result {
  const items = rawItems
    .map(toBoxItem)
    .filter((it): it is BoxItem => it !== null);
  if (items.length === 0) {
    return { text: '', columns: 1, tables: [], charCount: 0 };
  }

  const pageWidth = inferPageWidth(items, options?.pageWidth);
  const twoCol = detectTwoColumnGutter(items, pageWidth);
  const allTables: ExtractedTableBlock[] = [];
  const allLines: string[] = [];

  if (!twoCol) {
    const formatted = formatRegionLines(items);
    const text = formatted.lines.join('\n').trim();
    return {
      text,
      columns: 1,
      tables: formatted.tables,
      charCount: text.length,
    };
  }

  const colItems = [...twoCol.left, ...twoCol.right];
  let colMinY = Infinity;
  for (const it of colItems) {
    if (it.y < colMinY) colMinY = it.y;
  }

  const topBand: BoxItem[] = [];
  const bottomBand: BoxItem[] = [];
  for (const w of twoCol.wide) {
    if (w.y < colMinY) {
      bottomBand.push(w);
    } else {
      topBand.push(w);
    }
  }

  for (const region of [topBand, twoCol.left, twoCol.right, bottomBand]) {
    if (region.length === 0) continue;
    const formatted = formatRegionLines(region);
    const baseOffset = allLines.length;
    allLines.push(...formatted.lines);
    for (const t of formatted.tables) {
      allTables.push({ startRow: baseOffset + t.startRow, rows: t.rows });
    }
  }

  const text = allLines.join('\n').trim();
  return {
    text,
    columns: 2,
    tables: allTables,
    charCount: text.length,
  };
}
