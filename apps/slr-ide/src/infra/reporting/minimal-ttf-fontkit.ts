import type { PDFDocument } from 'pdf-lib';

type FontkitArg = Parameters<PDFDocument['registerFontkit']>[0];
type FontkitFont = ReturnType<FontkitArg['create']>;
type FontkitGlyph = ReturnType<FontkitFont['glyphForCodePoint']>;

interface TableEntry {
  readonly offset: number;
  readonly length: number;
}

function readTableDirectory(view: DataView): Map<string, TableEntry> {
  const numTables = view.getUint16(4, false);
  const tables = new Map<string, TableEntry>();
  for (let i = 0; i < numTables; i += 1) {
    const off = 12 + i * 16;
    const tag = String.fromCharCode(
      view.getUint8(off),
      view.getUint8(off + 1),
      view.getUint8(off + 2),
      view.getUint8(off + 3)
    );
    tables.set(tag, {
      offset: view.getUint32(off + 8, false),
      length: view.getUint32(off + 12, false),
    });
  }
  return tables;
}

function parseCmapFormat4(view: DataView, sub: number, map: Map<number, number>): void {
  const segCount = view.getUint16(sub + 6, false) / 2;
  const endCodeOff = sub + 14;
  const startCodeOff = endCodeOff + segCount * 2 + 2;
  const idDeltaOff = startCodeOff + segCount * 2;
  const idRangeOffsetOff = idDeltaOff + segCount * 2;

  for (let s = 0; s < segCount; s += 1) {
    const endCode = view.getUint16(endCodeOff + s * 2, false);
    const startCode = view.getUint16(startCodeOff + s * 2, false);
    if (startCode === 0xffff && endCode === 0xffff) continue;
    const idDelta = view.getInt16(idDeltaOff + s * 2, false);
    const idRangeOffset = view.getUint16(idRangeOffsetOff + s * 2, false);
    for (let cp = startCode; cp <= endCode; cp += 1) {
      let gid = 0;
      if (idRangeOffset === 0) {
        gid = (cp + idDelta) & 0xffff;
      } else {
        const addr = idRangeOffsetOff + s * 2 + idRangeOffset + (cp - startCode) * 2;
        const rawGid = view.getUint16(addr, false);
        gid = rawGid === 0 ? 0 : (rawGid + idDelta) & 0xffff;
      }
      if (gid !== 0) map.set(cp, gid);
    }
  }
}

function parseCmapFormat12(view: DataView, sub: number, map: Map<number, number>): void {
  const numGroups = view.getUint32(sub + 12, false);
  for (let g = 0; g < numGroups; g += 1) {
    const base = sub + 16 + g * 12;
    const startCp = view.getUint32(base, false);
    const endCp = view.getUint32(base + 4, false);
    const startGid = view.getUint32(base + 8, false);
    for (let cp = startCp; cp <= endCp; cp += 1) {
      const gid = startGid + (cp - startCp);
      if (gid !== 0) map.set(cp, gid);
    }
  }
}

function parseCmapTable(view: DataView, cmapOffset: number): Map<number, number> {
  const map = new Map<number, number>();
  const numSubtables = view.getUint16(cmapOffset + 2, false);
  let chosenFormat4: number | null = null;
  let chosenFormat12: number | null = null;

  for (let i = 0; i < numSubtables; i += 1) {
    const rec = cmapOffset + 4 + i * 8;
    const pid = view.getUint16(rec, false);
    const eid = view.getUint16(rec + 2, false);
    const sub = cmapOffset + view.getUint32(rec + 4, false);
    const format = view.getUint16(sub, false);
    if (format === 12 && ((pid === 3 && eid === 10) || pid === 0)) {
      chosenFormat12 = sub;
    } else if (format === 4 && ((pid === 3 && eid === 1) || (pid === 0 && eid === 3))) {
      if (chosenFormat4 === null || pid === 3) chosenFormat4 = sub;
    }
  }
  if (chosenFormat4 !== null) parseCmapFormat4(view, chosenFormat4, map);
  if (chosenFormat12 !== null) parseCmapFormat12(view, chosenFormat12, map);
  return map;
}

function parsePostscriptName(view: DataView, nameOffset: number): string {
  const count = view.getUint16(nameOffset + 2, false);
  const storageOffset = nameOffset + view.getUint16(nameOffset + 4, false);
  for (let i = 0; i < count; i += 1) {
    const rec = nameOffset + 6 + i * 12;
    const pid = view.getUint16(rec, false);
    const nameId = view.getUint16(rec + 6, false);
    const length = view.getUint16(rec + 8, false);
    const offset = storageOffset + view.getUint16(rec + 10, false);
    if (nameId !== 6) continue;
    if (pid === 3) {
      let out = '';
      for (let j = 0; j < length; j += 2) {
        out += String.fromCharCode(view.getUint16(offset + j, false));
      }
      return out;
    }
    if (pid === 1) {
      let out = '';
      for (let j = 0; j < length; j += 1) {
        out += String.fromCharCode(view.getUint8(offset + j));
      }
      return out;
    }
  }
  return 'CustomTrueTypeFont';
}

function parseAdvanceWidths(
  view: DataView,
  hmtxOffset: number,
  numberOfHMetrics: number,
  numGlyphs: number
): number[] {
  const widths = new Array<number>(numGlyphs);
  let lastWidth = 0;
  for (let gid = 0; gid < numGlyphs; gid += 1) {
    if (gid < numberOfHMetrics) {
      lastWidth = view.getUint16(hmtxOffset + gid * 4, false);
    }
    widths[gid] = lastWidth;
  }
  return widths;
}

function createFontInstance(bytes: Uint8Array): FontkitFont {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tables = readTableDirectory(view);
  const head = tables.get('head');
  const hhea = tables.get('hhea');
  const maxp = tables.get('maxp');
  const hmtx = tables.get('hmtx');
  const cmapEntry = tables.get('cmap');
  if (!head || !hhea || !maxp || !hmtx || !cmapEntry) {
    throw new Error('TrueType font is missing required SFNT tables.');
  }

  const unitsPerEm = view.getUint16(head.offset + 18, false);
  const minX = view.getInt16(head.offset + 36, false);
  const minY = view.getInt16(head.offset + 38, false);
  const maxX = view.getInt16(head.offset + 40, false);
  const maxY = view.getInt16(head.offset + 42, false);
  const macStyle = view.getUint16(head.offset + 44, false);

  const ascent = view.getInt16(hhea.offset + 4, false);
  const descent = view.getInt16(hhea.offset + 6, false);
  const lineGap = view.getInt16(hhea.offset + 8, false);
  const numberOfHMetrics = view.getUint16(hhea.offset + 34, false);
  const numGlyphs = view.getUint16(maxp.offset + 4, false);

  const os2 = tables.get('OS/2');
  const os2Version = os2 ? view.getUint16(os2.offset, false) : 0;
  const sFamilyClass = os2 ? view.getInt16(os2.offset + 30, false) : 0;
  const xHeight = os2 && os2Version >= 2 ? view.getInt16(os2.offset + 86, false) : Math.round(ascent * 0.52);
  const capHeight = os2 && os2Version >= 2 ? view.getInt16(os2.offset + 88, false) : Math.round(ascent * 0.72);

  const post = tables.get('post');
  const italicAngle = post ? view.getInt32(post.offset + 4, false) / 65536 : 0;
  const isFixedPitch = post ? view.getUint32(post.offset + 12, false) !== 0 : false;
  const nameEntry = tables.get('name');
  const postscriptName = nameEntry ? parsePostscriptName(view, nameEntry.offset) : 'CustomTrueTypeFont';

  const cmap = parseCmapTable(view, cmapEntry.offset);
  const advanceWidths = parseAdvanceWidths(view, hmtx.offset, numberOfHMetrics, numGlyphs);
  const usedCodePoints = new Set<number>();

  const glyphForCodePoint = (codePoint: number): FontkitGlyph => {
    const mapped = cmap.get(codePoint);
    const gid = mapped !== undefined ? mapped : (cmap.get(0x3f) ?? 0);
    const width = advanceWidths[gid] ?? 0;
    return {
      id: gid,
      codePoints: [codePoint],
      advanceWidth: width,
    } as FontkitGlyph;
  };

  return {
    postscriptName,
    unitsPerEm,
    ascent,
    descent,
    lineGap,
    italicAngle,
    capHeight,
    xHeight,
    cff: null,
    bbox: { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY },
    'OS/2': { sFamilyClass },
    head: { macStyle: { italic: (macStyle & 2) !== 0 } },
    post: { isFixedPitch },
    get characterSet(): number[] {
      return usedCodePoints.size > 0 ? Array.from(usedCodePoints) : [0x20];
    },
    glyphForCodePoint,
    layout(str: string) {
      const glyphs: FontkitGlyph[] = [];
      let totalAdvance = 0;
      for (const ch of str) {
        const cp = ch.codePointAt(0) ?? 0x20;
        const resolvedCp = cmap.has(cp) ? cp : (cmap.has(0x3f) ? 0x3f : 0x20);
        if (cmap.has(resolvedCp)) usedCodePoints.add(resolvedCp);
        const g = glyphForCodePoint(resolvedCp);
        glyphs.push(g);
        totalAdvance += g.advanceWidth;
      }
      return {
        glyphs,
        positions: glyphs.map((g) => ({ xAdvance: g.advanceWidth, yAdvance: 0, xOffset: 0, yOffset: 0 })),
        advanceWidth: totalAdvance,
      } as ReturnType<FontkitFont['layout']>;
    },
  } as unknown as FontkitFont;
}

export const minimalTtfFontkit: FontkitArg = {
  create(buffer: Uint8Array) {
    return createFontInstance(buffer);
  },
};
