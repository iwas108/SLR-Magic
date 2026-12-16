import fs from 'node:fs';
import { resolveNodeModuleFile } from '../paths/workspace-paths';
import {
  PDFDocument,
  type PDFFont,
  type PDFPage,
  appendBezierCurve,
  closePath,
  degrees,
  fill,
  fillAndStroke,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  rgb,
  setCharacterSpacing,
  setFillingColor,
  setLineWidth,
  setStrokingColor,
  stroke,
  type RGB,
} from 'pdf-lib';
import { minimalTtfFontkit } from './minimal-ttf-fontkit';
import {
  parsePrismaSvg,
  type SvgLineElement,
  type SvgRectElement,
  type SvgTextElement,
  type SvgViewBox,
} from './prisma-svg-parser';

const SVG_TO_PDF_SCALE = 0.75; // 96 CSS px -> 72 PDF pt
const PAGE_MARGIN_PT = 16;
const BEZIER_CIRCLE_KAPPA = 0.5522847498;

const fontByteCache = new Map<string, Uint8Array>();

function loadStandardFontBytes(fileName: string): Uint8Array {
  const cached = fontByteCache.get(fileName);
  if (cached) return cached;

  const candidate = resolveNodeModuleFile(`pdfjs-dist/standard_fonts/${fileName}`);
  if (fs.existsSync(candidate)) {
    const bytes = new Uint8Array(fs.readFileSync(candidate));
    fontByteCache.set(fileName, bytes);
    return bytes;
  }
  throw new Error(`Required TrueType font not found: ${fileName}`);
}

function parseHexRgb(color: string): RGB {
  const hex = color.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(hex)) {
    const r = parseInt(hex[0]! + hex[0]!, 16) / 255;
    const g = parseInt(hex[1]! + hex[1]!, 16) / 255;
    const b = parseInt(hex[2]! + hex[2]!, 16) / 255;
    return rgb(r, g, b);
  }
  if (/^[0-9a-fA-F]{6}$/.test(hex)) {
    const r = parseInt(hex.slice(0, 2), 16) / 255;
    const g = parseInt(hex.slice(2, 4), 16) / 255;
    const b = parseInt(hex.slice(4, 6), 16) / 255;
    return rgb(r, g, b);
  }
  return rgb(0.12, 0.16, 0.22);
}

interface CoordMapper {
  readonly viewBox: SvgViewBox;
  readonly pageWidth: number;
  readonly pageHeight: number;
  tx(x: number): number;
  ty(y: number): number;
}

function createCoordMapper(viewBox: SvgViewBox): CoordMapper {
  const pageWidth = viewBox.width * SVG_TO_PDF_SCALE + PAGE_MARGIN_PT * 2;
  const pageHeight = viewBox.height * SVG_TO_PDF_SCALE + PAGE_MARGIN_PT * 2;
  return {
    viewBox,
    pageWidth,
    pageHeight,
    tx: (x: number) => PAGE_MARGIN_PT + (x - viewBox.x) * SVG_TO_PDF_SCALE,
    ty: (y: number) => pageHeight - PAGE_MARGIN_PT - (y - viewBox.y) * SVG_TO_PDF_SCALE,
  };
}

function drawRoundedRect(page: PDFPage, elem: SvgRectElement, map: CoordMapper): void {
  const px = map.tx(elem.x);
  const py = map.ty(elem.y + elem.height);
  const pw = elem.width * SVG_TO_PDF_SCALE;
  const ph = elem.height * SVG_TO_PDF_SCALE;
  const r = Math.min(Math.max(0, elem.rx * SVG_TO_PDF_SCALE), pw / 2, ph / 2);

  page.pushOperators(pushGraphicsState());
  if (elem.fill) page.pushOperators(setFillingColor(parseHexRgb(elem.fill)));
  if (elem.stroke) {
    page.pushOperators(setStrokingColor(parseHexRgb(elem.stroke)));
    page.pushOperators(setLineWidth(elem.strokeWidth * SVG_TO_PDF_SCALE));
  }

  if (r <= 0.01) {
    page.pushOperators(rectangle(px, py, pw, ph));
  } else {
    const k = r * BEZIER_CIRCLE_KAPPA;
    page.pushOperators(
      moveTo(px + r, py),
      lineTo(px + pw - r, py),
      appendBezierCurve(px + pw - r + k, py, px + pw, py + r - k, px + pw, py + r),
      lineTo(px + pw, py + ph - r),
      appendBezierCurve(px + pw, py + ph - r + k, px + pw - r + k, py + ph, px + pw - r, py + ph),
      lineTo(px + r, py + ph),
      appendBezierCurve(px + r - k, py + ph, px, py + ph - r + k, px, py + ph - r),
      lineTo(px, py + r),
      appendBezierCurve(px, py + r - k, px + r - k, py, px + r, py),
      closePath()
    );
  }

  if (elem.fill && elem.stroke) page.pushOperators(fillAndStroke());
  else if (elem.fill) page.pushOperators(fill());
  else if (elem.stroke) page.pushOperators(stroke());
  page.pushOperators(popGraphicsState());
}

function drawLineWithMarker(page: PDFPage, elem: SvgLineElement, map: CoordMapper): void {
  const px1 = map.tx(elem.x1);
  const py1 = map.ty(elem.y1);
  const px2 = map.tx(elem.x2);
  const py2 = map.ty(elem.y2);
  const dx = px2 - px1;
  const dy = py2 - py1;
  const len = Math.hypot(dx, dy);
  const color = parseHexRgb(elem.stroke);
  const lineWidthPt = elem.strokeWidth * SVG_TO_PDF_SCALE;

  if (!elem.hasArrowEnd || len <= 0.001) {
    page.drawLine({ start: { x: px1, y: py1 }, end: { x: px2, y: py2 }, thickness: lineWidthPt, color });
    return;
  }

  const ux = dx / len;
  const uy = dy / len;
  const arrowLen = Math.min(len, 6 * lineWidthPt);
  const arrowHalfWidth = 2.6 * lineWidthPt;
  const baseX = px2 - ux * arrowLen;
  const baseY = py2 - uy * arrowLen;

  page.drawLine({
    start: { x: px1, y: py1 },
    end: { x: baseX + ux * (arrowLen * 0.15), y: baseY + uy * (arrowLen * 0.15) },
    thickness: lineWidthPt,
    color,
  });

  const leftX = baseX - uy * arrowHalfWidth;
  const leftY = baseY + ux * arrowHalfWidth;
  const rightX = baseX + uy * arrowHalfWidth;
  const rightY = baseY - ux * arrowHalfWidth;

  page.pushOperators(
    pushGraphicsState(),
    setFillingColor(color),
    moveTo(px2, py2),
    lineTo(leftX, leftY),
    lineTo(rightX, rightY),
    closePath(),
    fill(),
    popGraphicsState()
  );
}

function drawVectorText(
  page: PDFPage,
  elem: SvgTextElement,
  regularFont: PDFFont,
  boldFont: PDFFont,
  map: CoordMapper
): void {
  const font = elem.isBold ? boldFont : regularFont;
  const fontSizePt = elem.fontSize * SVG_TO_PDF_SCALE;
  const charCount = Array.from(elem.text).length;
  const spacingPt = elem.letterSpacing > 0 ? elem.letterSpacing * SVG_TO_PDF_SCALE : 0;
  const extraSpacingWidthPt = charCount > 1 ? spacingPt * (charCount - 1) : 0;
  const textWidthSvg = (font.widthOfTextAtSize(elem.text, fontSizePt) + extraSpacingWidthPt) / SVG_TO_PDF_SCALE;

  let anchorOffsetSvg = 0;
  if (elem.textAnchor === 'middle') anchorOffsetSvg = -textWidthSvg / 2;
  else if (elem.textAnchor === 'end') anchorOffsetSvg = -textWidthSvg;

  let svgStartX = elem.x + anchorOffsetSvg;
  let svgStartY = elem.y;
  let pdfRotateDeg = 0;

  if (elem.rotate) {
    const rad = (elem.rotate.angleDeg * Math.PI) / 180;
    const relX = svgStartX - elem.rotate.cx;
    const relY = svgStartY - elem.rotate.cy;
    svgStartX = elem.rotate.cx + relX * Math.cos(rad) - relY * Math.sin(rad);
    svgStartY = elem.rotate.cy + relX * Math.sin(rad) + relY * Math.cos(rad);
    pdfRotateDeg = -elem.rotate.angleDeg;
  }

  if (spacingPt > 0) page.pushOperators(setCharacterSpacing(spacingPt));
  page.drawText(elem.text, {
    x: map.tx(svgStartX),
    y: map.ty(svgStartY),
    size: fontSizePt,
    font,
    color: parseHexRgb(elem.fill),
    rotate: pdfRotateDeg !== 0 ? degrees(pdfRotateDeg) : undefined,
  });
  if (spacingPt > 0) page.pushOperators(setCharacterSpacing(0));
}

export async function renderPrismaSvgToPdf(svg: string): Promise<Uint8Array> {
  const parsed = parsePrismaSvg(svg);
  const map = createCoordMapper(parsed.viewBox);

  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(minimalTtfFontkit);
  pdfDoc.setTitle('PRISMA 2020 Flow Diagram');
  pdfDoc.setCreator('SLR-Magic v2');
  pdfDoc.setProducer('SLR-Magic v2 Vector SVG-to-PDF');

  const regularFont = await pdfDoc.embedFont(loadStandardFontBytes('LiberationSans-Regular.ttf'), { subset: false });
  const boldFont = await pdfDoc.embedFont(loadStandardFontBytes('LiberationSans-Bold.ttf'), { subset: false });

  const page = pdfDoc.addPage([map.pageWidth, map.pageHeight]);
  page.drawRectangle({
    x: 0,
    y: 0,
    width: map.pageWidth,
    height: map.pageHeight,
    color: rgb(1, 1, 1),
  });

  for (const primitive of parsed.primitives) {
    if (primitive.kind === 'rect') drawRoundedRect(page, primitive, map);
    else if (primitive.kind === 'line') drawLineWithMarker(page, primitive, map);
    else drawVectorText(page, primitive, regularFont, boldFont, map);
  }

  return pdfDoc.save({ useObjectStreams: false });
}
