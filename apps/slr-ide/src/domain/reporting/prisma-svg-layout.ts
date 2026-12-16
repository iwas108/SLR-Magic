export function estimateTextWidth(text: string, fontSize: number = 12): number {
  const scale = fontSize / 12;
  let w = 0;
  for (const ch of text) {
    if (/[il1.,':;!|]/.test(ch)) w += 4 * scale;
    else if (/[mwMW@#%&]/.test(ch)) w += 9.5 * scale;
    else if (/[A-Z]/.test(ch)) w += 7.8 * scale;
    else if (/\s/.test(ch)) w += 4.5 * scale;
    else w += 6.8 * scale;
  }
  return w;
}

export function wrapPrismaLine(
  line: string,
  maxWidthPx: number,
  fontSize: number = 12
): string[] {
  if (!line || estimateTextWidth(line, fontSize) <= maxWidthPx) {
    return [line];
  }

  // Preserve atomic tokens like (n = 24), (n = 1,234), and n = 24
  const normalized = line
    .replace(/\(n\s*=\s*([0-9,]+)\)/g, '(n\u00A0=\u00A0$1)')
    .replace(/\bn\s*=\s*([0-9,]+)/g, 'n\u00A0=\u00A0$1');
  const words = normalized.split(/[ \t]+/).filter((w) => w.length > 0);

  const lines: string[] = [];
  let currentLine = '';
  const indent = line.startsWith('• ') ? '  ' : '';

  for (const word of words) {
    const cleanWord = word.replace(/\u00A0/g, ' ');
    const testLine = currentLine.length === 0 ? cleanWord : `${currentLine} ${cleanWord}`;
    const testWidth = estimateTextWidth(testLine, fontSize);

    if (testWidth <= maxWidthPx || currentLine.length === 0) {
      currentLine = testLine;
    } else {
      lines.push(currentLine.trimEnd());
      currentLine = `${indent}${cleanWord}`;
    }
  }

  if (currentLine.length > 0) {
    lines.push(currentLine.trimEnd());
  }

  return lines;
}

export interface BoxDescriptor {
  readonly id: string;
  readonly title: string;
  readonly rawLines: ReadonlyArray<string>;
  readonly width: number;
  readonly href: string;
  readonly fill?: string;
  readonly x: number;
}

export interface ComputedBox extends BoxDescriptor {
  readonly wrappedLines: ReadonlyArray<string>;
  readonly height: number;
  readonly y: number;
}

export interface RowLayout {
  readonly y: number;
  readonly height: number;
  readonly boxes: ReadonlyArray<ComputedBox>;
}

export interface PrismaFlowLayout {
  readonly totalHeight: number;
  readonly rows: ReadonlyArray<RowLayout>;
  readonly reconciliationY: number;
}

export function computePrismaRowHeight(
  boxLinesList: ReadonlyArray<{ rawLines: ReadonlyArray<string>; width: number }>
): { maxRowHeight: number; wrappedPerBox: string[][] } {
  const wrappedPerBox: string[][] = [];
  let maxBoxHeight = 70;

  for (const box of boxLinesList) {
    const contentWidth = Math.max(100, box.width - 24);
    const allWrapped: string[] = [];
    for (const raw of box.rawLines) {
      const wrapped = wrapPrismaLine(raw, contentWidth, 12);
      allWrapped.push(...wrapped);
    }
    wrappedPerBox.push(allWrapped);
    const naturalHeight = Math.max(70, 38 + allWrapped.length * 16);
    if (naturalHeight > maxBoxHeight) {
      maxBoxHeight = naturalHeight;
    }
  }

  return { maxRowHeight: maxBoxHeight, wrappedPerBox };
}
