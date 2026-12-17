export interface SvgViewBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface SvgRectElement {
  readonly kind: 'rect';
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly rx: number;
  readonly fill: string | null;
  readonly stroke: string | null;
  readonly strokeWidth: number;
}

export interface SvgLineElement {
  readonly kind: 'line';
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly stroke: string;
  readonly strokeWidth: number;
  readonly hasArrowEnd: boolean;
}

export interface SvgTextTransform {
  readonly angleDeg: number;
  readonly cx: number;
  readonly cy: number;
}

export interface SvgTextElement {
  readonly kind: 'text';
  readonly x: number;
  readonly y: number;
  readonly fontSize: number;
  readonly isBold: boolean;
  readonly fill: string;
  readonly textAnchor: 'start' | 'middle' | 'end';
  readonly letterSpacing: number;
  readonly rotate: SvgTextTransform | null;
  readonly text: string;
}

export type ParsedSvgPrimitive = SvgRectElement | SvgLineElement | SvgTextElement;

export interface ParsedPrismaSvg {
  readonly viewBox: SvgViewBox;
  readonly primitives: ReadonlyArray<ParsedSvgPrimitive>;
}

const XML_ENTITY_MAP: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&apos;': "'",
};

export function unescapeXmlText(text: string): string {
  return text.replace(/&(amp|lt|gt|quot|apos);|&#(\d+);|&#x([0-9a-fA-F]+);/g, (full, named, dec, hex) => {
    if (named) return XML_ENTITY_MAP[`&${named};`] ?? full;
    if (dec) return String.fromCodePoint(parseInt(dec, 10));
    if (hex) return String.fromCodePoint(parseInt(hex, 16));
    return full;
  });
}

function parseAttrs(attrString: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRe = /([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match: RegExpExecArray | null;
  while ((match = attrRe.exec(attrString)) !== null) {
    attrs[match[1]!] = match[2] ?? match[3] ?? '';
  }
  return attrs;
}

function parseNumber(val: string | undefined, fallback: number): number {
  if (!val) return fallback;
  const parsed = Number.parseFloat(val);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function parseRotate(transform: string | undefined): SvgTextTransform | null {
  if (!transform) return null;
  const match = transform.match(/rotate\(\s*([+-]?[\d.]+)(?:[\s,]+([+-]?[\d.]+)[\s,]+([+-]?[\d.]+))?\s*\)/);
  if (!match) return null;
  const angleDeg = Number.parseFloat(match[1]!);
  const cx = match[2] ? Number.parseFloat(match[2]) : 0;
  const cy = match[3] ? Number.parseFloat(match[3]) : 0;
  if (!Number.isFinite(angleDeg) || !Number.isFinite(cx) || !Number.isFinite(cy)) return null;
  return { angleDeg, cx, cy };
}

function parseTextAnchor(val: string | undefined): 'start' | 'middle' | 'end' {
  if (val === 'middle' || val === 'end') return val;
  return 'start';
}

function isBoldFontWeight(val: string | undefined): boolean {
  if (!val) return false;
  if (val.toLowerCase() === 'bold') return true;
  const num = Number.parseFloat(val);
  return Number.isFinite(num) && num >= 600;
}

function normalizeTextContent(raw: string): string {
  return unescapeXmlText(raw).replace(/\s+/g, ' ').trim();
}

export function parsePrismaSvg(svg: string): ParsedPrismaSvg {
  const vbMatch = svg.match(/<svg\b[^>]*\bviewBox\s*=\s*["']([^"']+)["']/i);
  if (!vbMatch) {
    throw new Error('SVG is missing a valid viewBox attribute.');
  }
  const vbParts = vbMatch[1]!.trim().split(/[\s,]+/).map(Number);
  if (vbParts.length !== 4 || vbParts.some((n) => !Number.isFinite(n))) {
    throw new Error(`Invalid SVG viewBox: "${vbMatch[1]}"`);
  }
  const viewBox: SvgViewBox = {
    x: vbParts[0]!,
    y: vbParts[1]!,
    width: vbParts[2]!,
    height: vbParts[3]!,
  };
  if (viewBox.width <= 0 || viewBox.height <= 0) {
    throw new Error(`Invalid SVG viewBox dimensions: ${viewBox.width}x${viewBox.height}`);
  }

  const cleanBody = svg
    .replace(/<defs\b[^>]*>[\s\S]*?<\/defs>/gi, '')
    .replace(/<desc\b[^>]*>[\s\S]*?<\/desc>/gi, '');

  const primitives: ParsedSvgPrimitive[] = [];
  const elemRe = /<(rect|line)\b([^>]*?)\/?>|<text\b([^>]*)>([\s\S]*?)<\/text>/gi;
  let match: RegExpExecArray | null;

  while ((match = elemRe.exec(cleanBody)) !== null) {
    if (match[1]?.toLowerCase() === 'rect') {
      const a = parseAttrs(match[2] ?? '');
      const fillRaw = a.fill?.trim();
      const strokeRaw = a.stroke?.trim();
      primitives.push({
        kind: 'rect',
        x: parseNumber(a.x, 0),
        y: parseNumber(a.y, 0),
        width: parseNumber(a.width, 0),
        height: parseNumber(a.height, 0),
        rx: parseNumber(a.rx ?? a.ry, 0),
        fill: fillRaw && fillRaw !== 'none' ? fillRaw : null,
        stroke: strokeRaw && strokeRaw !== 'none' ? strokeRaw : null,
        strokeWidth: parseNumber(a['stroke-width'], 1),
      });
    } else if (match[1]?.toLowerCase() === 'line') {
      const a = parseAttrs(match[2] ?? '');
      primitives.push({
        kind: 'line',
        x1: parseNumber(a.x1, 0),
        y1: parseNumber(a.y1, 0),
        x2: parseNumber(a.x2, 0),
        y2: parseNumber(a.y2, 0),
        stroke: a.stroke?.trim() || '#1f2937',
        strokeWidth: parseNumber(a['stroke-width'], 1.5),
        hasArrowEnd: Boolean(a['marker-end'] && a['marker-end'].includes('#arrow')),
      });
    } else {
      const a = parseAttrs(match[3] ?? '');
      const text = normalizeTextContent(match[4] ?? '');
      if (!text) continue;
      primitives.push({
        kind: 'text',
        x: parseNumber(a.x, 0),
        y: parseNumber(a.y, 0),
        fontSize: parseNumber(a['font-size'], 12),
        isBold: isBoldFontWeight(a['font-weight']),
        fill: a.fill?.trim() || '#111827',
        textAnchor: parseTextAnchor(a['text-anchor']),
        letterSpacing: parseNumber(a['letter-spacing'], 0),
        rotate: parseRotate(a.transform),
        text,
      });
    }
  }

  return { viewBox, primitives };
}

export function extractVisibleSvgTexts(svg: string): string[] {
  const parsed = parsePrismaSvg(svg);
  const texts: string[] = [];
  for (const p of parsed.primitives) {
    if (p.kind === 'text') texts.push(p.text);
  }
  return texts;
}
