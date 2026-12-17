import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { PDFArray, PDFDocument, PDFName, PDFRawStream, StandardFonts, rgb } from 'pdf-lib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  runImageDownsampleRung,
} from '@/infra/fulltext/pdf-image-optimizer';
import { optimizeOversizedPdfFile } from '@/infra/fulltext/pdf-lossless-and-image-optimizer';
import { inspectPdfStructure } from '@/infra/fulltext/pdf-structure-inspector';

function buildSmoothRgbBuffer(width: number, height: number): Buffer {
  const raw = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = y * width + x;
      raw[i * 3] = Math.round(127 + 120 * Math.sin(x / 30) * Math.cos(y / 30));
      raw[i * 3 + 1] = Math.round(127 + 120 * Math.sin(x / 50 + 1));
      raw[i * 3 + 2] = Math.round(127 + 120 * Math.cos(y / 40 + 2));
    }
  }
  return raw;
}

describe('M5.33.2 lossless Filter=None compression, Form XObject recursion, ICCBased, and Indexed', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m5332-'));
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('compresses uncompressed ICCBased images inside Form XObjects losslessly (rung LOSSLESS, identical pixels, untouched FontFile2)', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const page = doc.addPage([612, 792]);
    page.drawText('M5.33.2 Form XObject and ICCBased test.', { x: 50, y: 740, size: 12, font, color: rgb(0, 0, 0) });

    // Uncompressed FontFile2 stream attached to a custom font descriptor
    const fakeFontBytes = Buffer.from('UNCOMPRESSED_TRUETYPE_FONT_BYTES_0123456789'.repeat(20), 'latin1');
    const fontFileRef = doc.context.register(
      PDFRawStream.of(doc.context.obj({ Length1: fakeFontBytes.byteLength }), fakeFontBytes)
    );
    const fontDescRef = doc.context.register(
      doc.context.obj({ Type: PDFName.of('FontDescriptor'), FontName: PDFName.of('TestFont'), FontFile2: fontFileRef })
    );
    const customFontRef = doc.context.register(
      doc.context.obj({
        Type: PDFName.of('Font'),
        Subtype: PDFName.of('TrueType'),
        BaseFont: PDFName.of('TestFont'),
        FontDescriptor: fontDescRef,
      })
    );

    // ICCBased N=3 colour space
    const iccProfileRef = doc.context.register(doc.context.flateStream(Buffer.from('FAKE_SRGB_ICC_PROFILE'), { N: 3 }));
    const iccCs = doc.context.obj([PDFName.of('ICCBased'), iccProfileRef]);

    const w = 1200;
    const h = 1200;
    const rawRgb = buildSmoothRgbBuffer(w, h);
    const origPixelSha = crypto.createHash('sha256').update(rawRgb).digest('hex');

    const imgDict = doc.context.obj({
      Type: PDFName.of('XObject'),
      Subtype: PDFName.of('Image'),
      Width: w,
      Height: h,
      ColorSpace: iccCs,
      BitsPerComponent: 8,
    });
    const imgRef = doc.context.register(PDFRawStream.of(imgDict, rawRgb));

    // Indexed image (uncompressed) inside the same Form XObject
    const palette = Buffer.from([0, 0, 0, 255, 255, 255]);
    const indexedCs = doc.context.obj([PDFName.of('Indexed'), PDFName.of('DeviceRGB'), 1, doc.context.register(PDFRawStream.of(doc.context.obj({}), palette))]);
    const idxRaw = Buffer.alloc(600 * 600, 0);
    const idxImgRef = doc.context.register(
      PDFRawStream.of(
        doc.context.obj({
          Type: PDFName.of('XObject'),
          Subtype: PDFName.of('Image'),
          Width: 600,
          Height: 600,
          ColorSpace: indexedCs,
          BitsPerComponent: 8,
        }),
        idxRaw
      )
    );

    // Uncompressed Form XObject wrapping both images
    const formContent = Buffer.from('q 400 0 0 400 50 200 cm /ImIcc Do Q\n', 'latin1');
    const formRef = doc.context.register(
      PDFRawStream.of(
        doc.context.obj({
          Type: PDFName.of('XObject'),
          Subtype: PDFName.of('Form'),
          BBox: [0, 0, 612, 792],
          Resources: { XObject: { ImIcc: imgRef, ImIdx: idxImgRef } },
        }),
        formContent
      )
    );

    page.node.set(
      PDFName.of('Resources'),
      doc.context.obj({
        Font: { F1: font.ref, FCustom: customFontRef },
        XObject: { Fm1: formRef },
      })
    );

    const origBytes = await doc.save({ useObjectStreams: false });
    const origPath = path.join(tempDir, 'form-icc-orig.pdf');
    const derivedDir = path.join(tempDir, 'derived');
    fs.writeFileSync(origPath, origBytes);

    const optRes = await optimizeOversizedPdfFile({
      originalPath: origPath,
      derivedDir,
      originalFileId: 'file-m5332',
      originalTextPages: [{ pageNumber: 1, textRaw: 'M5.33.2 Form XObject and ICCBased test.' }],
      extractPagesFn: async () => ({ pages: [{ pageNumber: 1, textRaw: 'M5.33.2 Form XObject and ICCBased test.' }] }),
    });

    expect(optRes.status).toBe('PENDING_CONFIRMATION');
    expect(optRes.method).toBe('NODE_LOSSLESS');
    expect(optRes.ladderRung).toBe('LOSSLESS');
    expect(optRes.validation.passed).toBe(true);
    expect(optRes.derivedSizeBytes!).toBeLessThan(origBytes.byteLength);

    const derivedBytes = fs.readFileSync(optRes.derivedPath!);
    const derivedDoc = await PDFDocument.load(derivedBytes, { updateMetadata: false });
    const origStruct = await inspectPdfStructure(origBytes);
    const derivStruct = await inspectPdfStructure(derivedBytes);
    expect(derivStruct.fonts).toEqual(origStruct.fonts);
    expect(derivStruct.contentSha256).toBe(origStruct.contentSha256);

    // Verify ICCBased pixels are identical after FlateDecode, and Indexed stayed lossless FlateDecode
    let foundIcc = false;
    let foundIdx = false;
    for (const [, obj] of derivedDoc.context.enumerateIndirectObjects()) {
      if (!(obj instanceof PDFRawStream)) continue;
      const sub = derivedDoc.context.lookup(obj.dict.get(PDFName.of('Subtype')));
      if (!(sub instanceof PDFName) || sub.asString() !== '/Image') continue;
      const wObj = obj.dict.get(PDFName.of('Width'));
      const wVal = wObj && 'asNumber' in wObj ? (wObj as { asNumber(): number }).asNumber() : 0;
      const filter = derivedDoc.context.lookup(obj.dict.get(PDFName.of('Filter')));
      expect(filter instanceof PDFName ? filter.asString() : null).toBe('/FlateDecode');
      if (wVal === 1200) {
        foundIcc = true;
        const decoded = zlib.inflateSync(obj.contents);
        expect(crypto.createHash('sha256').update(decoded).digest('hex')).toBe(origPixelSha);
      } else if (wVal === 600) {
        foundIdx = true;
      }
    }
    expect(foundIcc).toBe(true);
    expect(foundIdx).toBe(true);
  });

  it('discovers ICCBased N=3 & N=1 inside Form XObject during downsampling while keeping ICCBased ColorSpace and keeping Indexed lossless', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([612, 792]);
    const icc3Ref = doc.context.register(doc.context.flateStream(Buffer.from('ICC3'), { N: 3 }));
    const icc1Ref = doc.context.register(doc.context.flateStream(Buffer.from('ICC1'), { N: 1 }));
    const raw3 = buildSmoothRgbBuffer(1800, 1800);
    const raw1 = Buffer.alloc(1800 * 1800);
    for (let y = 0; y < 1800; y += 1) {
      for (let x = 0; x < 1800; x += 1) {
        raw1[y * 1800 + x] = Math.round(((x * 255) / 1800 + 30 * Math.sin(y / 25)) % 256);
      }
    }

    const im3Ref = doc.context.register(
      PDFRawStream.of(
        doc.context.obj({
          Type: PDFName.of('XObject'), Subtype: PDFName.of('Image'),
          Width: 1800, Height: 1800, ColorSpace: [PDFName.of('ICCBased'), icc3Ref], BitsPerComponent: 8,
        }),
        raw3
      )
    );
    const im1Ref = doc.context.register(
      PDFRawStream.of(
        doc.context.obj({
          Type: PDFName.of('XObject'), Subtype: PDFName.of('Image'),
          Width: 1800, Height: 1800, ColorSpace: [PDFName.of('ICCBased'), icc1Ref], BitsPerComponent: 8,
        }),
        raw1
      )
    );
    const palette = Buffer.from([0, 0, 0, 255, 255, 255]);
    const idxRef = doc.context.register(
      PDFRawStream.of(
        doc.context.obj({
          Type: PDFName.of('XObject'), Subtype: PDFName.of('Image'),
          Width: 1800, Height: 1800,
          ColorSpace: [PDFName.of('Indexed'), PDFName.of('DeviceRGB'), 1, doc.context.register(PDFRawStream.of(doc.context.obj({}), palette))],
          BitsPerComponent: 8, Filter: PDFName.of('FlateDecode'),
        }),
        zlib.deflateSync(Buffer.alloc(1800 * 1800, 1))
      )
    );

    const formRef = doc.context.register(
      PDFRawStream.of(
        doc.context.obj({
          Type: PDFName.of('XObject'), Subtype: PDFName.of('Form'), BBox: [0, 0, 612, 792],
          Resources: { XObject: { Im3: im3Ref, Im1: im1Ref, ImIdx: idxRef } },
        }),
        Buffer.from('q Q\n', 'latin1')
      )
    );
    page.node.set(PDFName.of('Resources'), doc.context.obj({ XObject: { Fm1: formRef } }));

    const rawPdf = await doc.save({ useObjectStreams: false });
    const rungRes = await runImageDownsampleRung(rawPdf, {
      id: '150_Q80',
      targetDpi: 150,
      jpegQuality: 80,
      textRasterMinDpi: 150,
    });

    expect(rungRes.stats.skippedImages).toBe(1);
    expect(rungRes.stats.downsampledImages).toBe(2);
    const loaded = await PDFDocument.load(rungRes.pdfBytes, { updateMetadata: false });
    let iccPreserved = 0;
    let indexedStillFlate = 0;
    for (const [, obj] of loaded.context.enumerateIndirectObjects()) {
      if (!(obj instanceof PDFRawStream)) continue;
      const sub = loaded.context.lookup(obj.dict.get(PDFName.of('Subtype')));
      if (!(sub instanceof PDFName) || sub.asString() !== '/Image') continue;
      const cs = loaded.context.lookup(obj.dict.get(PDFName.of('ColorSpace')));
      const filter = loaded.context.lookup(obj.dict.get(PDFName.of('Filter')));
      if (cs instanceof PDFArray) {
        const first = loaded.context.lookup(cs.get(0));
        if (first instanceof PDFName && first.asString() === '/ICCBased') {
          expect(filter instanceof PDFName ? filter.asString() : null).toBe('/DCTDecode');
          iccPreserved += 1;
        } else if (first instanceof PDFName && first.asString() === '/Indexed') {
          expect(filter instanceof PDFName ? filter.asString() : null).toBe('/FlateDecode');
          indexedStillFlate += 1;
        }
      }
    }
    expect(iccPreserved).toBe(2);
    expect(indexedStillFlate).toBe(1);
  });
});
