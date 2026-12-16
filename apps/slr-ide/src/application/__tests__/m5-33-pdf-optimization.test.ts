import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PDFDocument, PDFName, PDFRawStream, StandardFonts, rgb } from 'pdf-lib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { validateDerivedPdf } from '@/infra/fulltext/pdf-derivative-validator';
import { runImageDownsampleRung } from '@/infra/fulltext/pdf-image-optimizer';
import { createSimpleTestPdf } from './fixtures/m4-pdf-fixtures';

async function buildSyntheticTextAndImagePdf(params: {
  readonly width: number;
  readonly height: number;
  readonly photoColors: boolean;
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([612, 792]);
  page.drawText('Synthetic SLR study full text page 1.', {
    x: 50,
    y: 740,
    size: 12,
    font,
    color: rgb(0, 0, 0),
  });

  const raw = Buffer.alloc(params.width * params.height * 3);
  for (let y = 0; y < params.height; y += 1) {
    for (let x = 0; x < params.width; x += 1) {
      const i = y * params.width + x;
      if (params.photoColors) {
        raw[i * 3] = Math.round(127 + 120 * Math.sin(x / 35) * Math.cos(y / 35));
        raw[i * 3 + 1] = Math.round(127 + 120 * Math.sin(x / 55 + 1));
        raw[i * 3 + 2] = Math.round(127 + 120 * Math.cos(y / 45 + 2));
      } else {
        const v = (x + y) % 2 === 0 ? 0 : 255;
        raw[i * 3] = v;
        raw[i * 3 + 1] = v;
        raw[i * 3 + 2] = v;
      }
    }
  }
  const imgDict = doc.context.obj({
    Type: PDFName.of('XObject'),
    Subtype: PDFName.of('Image'),
    Width: params.width,
    Height: params.height,
    ColorSpace: PDFName.of('DeviceRGB'),
    BitsPerComponent: 8,
  });
  const imgRef = doc.context.register(PDFRawStream.of(imgDict, raw));
  page.node.set(
    PDFName.of('Resources'),
    doc.context.obj({
      Font: { F1: font.ref },
      XObject: { Im1: imgRef },
    })
  );
  return doc.save({ useObjectStreams: false });
}

describe('M5.33 oversized PDF optimization and 5 validation gates', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m533-opt-'));
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('downsamples photo raster on synthetic PDF while keeping line-art lossless and passing all 5 gates', async () => {
    const photoPdf = await buildSyntheticTextAndImagePdf({
      width: 1800,
      height: 1800,
      photoColors: true,
    });
    const origPath = path.join(tempDir, 'photo-orig.pdf');
    const derivedPath = path.join(tempDir, 'photo-derived.pdf');
    fs.writeFileSync(origPath, photoPdf);

    const rungRes = await runImageDownsampleRung(photoPdf, {
      id: '200_Q85',
      targetDpi: 200,
      jpegQuality: 85,
      textRasterMinDpi: 150,
    });
    fs.writeFileSync(derivedPath, rungRes.pdfBytes);

    expect(rungRes.stats.downsampledImages).toBeGreaterThanOrEqual(1);
    expect(rungRes.stats.replacedImages[0]?.encoding).toBe('DCTDecode');
    expect(rungRes.stats.replacedImages[0]?.quality).toBe(85);
    expect(rungRes.stats.replacedImages[0]?.newEffectiveDpi).toBeLessThanOrEqual(205);

    const val = await validateDerivedPdf({
      originalPath: origPath,
      derivedPath,
      originalTextPages: [{ pageNumber: 1, textRaw: 'Synthetic SLR study full text page 1.' }],
      extractPagesFn: async () => ({
        pages: [{ pageNumber: 1, textRaw: 'Synthetic SLR study full text page 1.' }],
      }),
    });
    expect(val.passed).toBe(true);
    expect(val.pageCountEqual).toBe(true);
    expect(val.fontsEqual).toBe(true);
    expect(val.contentStreamsEqual).toBe(true);
    expect(val.extractedTextEqual).toBe(true);
    expect(val.underTargetBytes).toBe(true);

    const lineArtPdf = await buildSyntheticTextAndImagePdf({
      width: 1200,
      height: 1200,
      photoColors: false,
    });
    const lineRes = await runImageDownsampleRung(lineArtPdf, {
      id: '120_Q70',
      targetDpi: 120,
      jpegQuality: 70,
      textRasterMinDpi: 150,
    });
    expect(lineRes.stats.lineArtKeptLossless).toBe(1);
    expect(lineRes.stats.downsampledImages).toBe(0);
  });

  it('rejects tampering in all 4 structural/text gates', async () => {
    const origPdf = await createSimpleTestPdf('Gate test', 'Gate test page one.');
    const origPath = path.join(tempDir, 'gate-orig.pdf');
    fs.writeFileSync(origPath, origPdf);

    // 1. Page count mismatch
    const threePageDoc = await PDFDocument.create();
    threePageDoc.addPage([612, 792]);
    threePageDoc.addPage([612, 792]);
    threePageDoc.addPage([612, 792]);
    const threePagePath = path.join(tempDir, 'three-page.pdf');
    fs.writeFileSync(threePagePath, await threePageDoc.save());
    const v1 = await validateDerivedPdf({
      originalPath: origPath,
      derivedPath: threePagePath,
      originalTextPages: [{ pageNumber: 1, textRaw: 'Gate test page one.' }],
      extractPagesFn: async () => ({ pages: [{ pageNumber: 1, textRaw: 'Gate test page one.' }] }),
    });
    expect(v1.passed).toBe(false);
    expect(v1.pageCountEqual).toBe(false);

    // 2. Content stream tampered
    const modDoc = await PDFDocument.load(origPdf);
    const p0 = modDoc.getPage(0);
    p0.node.set(
      PDFName.of('Contents'),
      modDoc.context.register(modDoc.context.flateStream(Buffer.from('q Q\n% tampered\n', 'latin1')))
    );
    const contentTamperPath = path.join(tempDir, 'content-tamper.pdf');
    fs.writeFileSync(contentTamperPath, await modDoc.save());
    const v2 = await validateDerivedPdf({
      originalPath: origPath,
      derivedPath: contentTamperPath,
      originalTextPages: [{ pageNumber: 1, textRaw: 'Gate test page one.' }],
      extractPagesFn: async () => ({ pages: [{ pageNumber: 1, textRaw: 'Gate test page one.' }] }),
    });
    expect(v2.passed).toBe(false);
    expect(v2.contentStreamsEqual).toBe(false);

    // 3. Font list tampered
    const fontDoc = await PDFDocument.load(origPdf);
    const extraFont = await fontDoc.embedFont(StandardFonts.Courier);
    const fPage = fontDoc.getPage(0);
    const resDict = fPage.node.Resources();
    resDict?.set(PDFName.of('Font'), fontDoc.context.obj({ F99: extraFont.ref }));
    const fontTamperPath = path.join(tempDir, 'font-tamper.pdf');
    fs.writeFileSync(fontTamperPath, await fontDoc.save());
    const v3 = await validateDerivedPdf({
      originalPath: origPath,
      derivedPath: fontTamperPath,
      originalTextPages: [{ pageNumber: 1, textRaw: 'Gate test page one.' }],
      extractPagesFn: async () => ({ pages: [{ pageNumber: 1, textRaw: 'Gate test page one.' }] }),
    });
    expect(v3.passed).toBe(false);
    expect(v3.fontsEqual).toBe(false);

    // 4. Extracted text tampered
    const v4 = await validateDerivedPdf({
      originalPath: origPath,
      derivedPath: origPath,
      originalTextPages: [{ pageNumber: 1, textRaw: 'Gate test page one.' }],
      extractPagesFn: async () => ({ pages: [{ pageNumber: 1, textRaw: 'Altered extracted text!' }] }),
    });
    expect(v4.passed).toBe(false);
    expect(v4.extractedTextEqual).toBe(false);
  });
});
