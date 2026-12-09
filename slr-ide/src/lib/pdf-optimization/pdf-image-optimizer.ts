import zlib from 'node:zlib';
import sharp, { type Sharp } from 'sharp';
import {
  PDFArray,
  PDFBool,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
} from 'pdf-lib';
import {
  computeResampledDimensions,
  resolveRungTargetDpi,
  type DownsampleLadderRung,
  type ReplacedImageTelemetry,
} from './pdf-optimization';
import {
  analyzeSharpImageClass,
  tryDeflateIfSmaller,
  unfilterPngPredictor,
} from './pdf-image-sampler';
import {
  collectImageEntriesFromResources,
  collectProtectedStreamRefs,
  resolveIccBasedChannels,
} from './pdf-resource-walker';

export interface ImageOptimizationStats {
  readonly totalImages: number;
  readonly downsampledImages: number;
  readonly lineArtKeptLossless: number;
  readonly textTableFloored150Dpi: number;
  readonly skippedImages: number;
  readonly replacedImages: readonly ReplacedImageTelemetry[];
}

const UNSUPPORTED_FILTER = '__UNSUPPORTED__';

function getNumeric(doc: PDFDocument, obj: unknown): number | null {
  const looked = doc.context.lookup(obj as never);
  return looked instanceof PDFNumber ? looked.asNumber() : null;
}

function getFilterName(doc: PDFDocument, dict: PDFDict): string | null {
  if (!dict.has(PDFName.of('Filter'))) return null;
  const f = doc.context.lookup(dict.get(PDFName.of('Filter')));
  if (f instanceof PDFName) return f.asString();
  if (f instanceof PDFArray) {
    if (f.size() === 0) return null;
    if (f.size() === 1) {
      const first = doc.context.lookup(f.get(0));
      return first instanceof PDFName ? first.asString() : UNSUPPORTED_FILTER;
    }
    return UNSUPPORTED_FILTER;
  }
  return UNSUPPORTED_FILTER;
}

function decodeSharpInput(
  doc: PDFDocument,
  stream: PDFRawStream,
  width: number,
  height: number,
  bpc: number
): { readonly input: Sharp; readonly isIndexed: boolean } | null {
  const filter = getFilterName(doc, stream.dict);
  if (filter === UNSUPPORTED_FILTER) return null;
  const cs = doc.context.lookup(stream.dict.get(PDFName.of('ColorSpace')));
  const csName = cs instanceof PDFName ? cs.asString() : null;
  const isIndexed = cs instanceof PDFArray && doc.context.lookup(cs.get(0)) instanceof PDFName && (doc.context.lookup(cs.get(0)) as PDFName).asString() === '/Indexed';
  const iccChannels = resolveIccBasedChannels(doc, cs);

  if (filter === '/DCTDecode' || filter === '/JPXDecode') {
    return {
      input: sharp(Buffer.from(stream.contents), { failOn: 'none' }),
      isIndexed,
    };
  }
  if (bpc !== 8 || isIndexed) return null;

  let channels: 1 | 3 | null = null;
  if (csName === '/DeviceGray') channels = 1;
  else if (csName === '/DeviceRGB') channels = 3;
  else if (iccChannels !== null) channels = iccChannels;
  if (channels === null) return null;

  let pixels: Uint8Array = stream.contents;
  if (filter === '/FlateDecode') {
    try {
      pixels = zlib.inflateSync(pixels);
    } catch {
      return null;
    }
  } else if (filter !== null) {
    return null;
  }

  const dp = doc.context.lookup(stream.dict.get(PDFName.of('DecodeParms')));
  const predictor = dp instanceof PDFDict ? (getNumeric(doc, dp.get(PDFName.of('Predictor'))) ?? 1) : 1;
  if (predictor >= 10) {
    const unfiltered = unfilterPngPredictor(pixels, width, channels, bpc);
    if (!unfiltered) return null;
    pixels = unfiltered;
  } else if (predictor > 1) {
    return null;
  }

  if (pixels.byteLength < width * height * channels) return null;
  return {
    input: sharp(Buffer.from(pixels.subarray(0, width * height * channels)), {
      raw: { width, height, channels },
    }),
    isIndexed: false,
  };
}

export async function runLosslessPdfPass(originalBytes: Uint8Array): Promise<Uint8Array> {
  const doc = await PDFDocument.load(originalBytes, { updateMetadata: false });
  const protectedRefs = collectProtectedStreamRefs(doc);

  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    if (protectedRefs.has(ref.toString())) continue;
    if (obj.dict.has(PDFName.of('Length1')) || obj.dict.has(PDFName.of('Length2')) || obj.dict.has(PDFName.of('Length3'))) continue;

    const subtype = doc.context.lookup(obj.dict.get(PDFName.of('Subtype')));
    const isImageOrForm = subtype instanceof PDFName && (subtype.asString() === '/Image' || subtype.asString() === '/Form');
    if (!isImageOrForm) continue;

    const filter = getFilterName(doc, obj.dict);
    if (!filter) {
      const deflated = tryDeflateIfSmaller(obj.contents, obj.contents.byteLength);
      if (deflated) {
        obj.dict.set(PDFName.of('Filter'), PDFName.of('FlateDecode'));
        obj.dict.set(PDFName.of('Length'), PDFNumber.of(deflated.byteLength));
        (obj as unknown as { contents: Uint8Array }).contents = deflated;
      }
    }
  }
  return doc.save({ useObjectStreams: true, addDefaultPage: false, updateFieldAppearances: false });
}

export async function runImageDownsampleRung(
  originalBytes: Uint8Array,
  rung: DownsampleLadderRung
): Promise<{ readonly pdfBytes: Uint8Array; readonly stats: ImageOptimizationStats }> {
  const doc = await PDFDocument.load(originalBytes, { updateMetadata: false });
  const pages = doc.getPages();
  const seenImageRefs = new Set<string>();
  const seenFormRefs = new Set<string>();
  const replacedImages: ReplacedImageTelemetry[] = [];
  let totalImages = 0;
  let downsampledImages = 0;
  let lineArtKeptLossless = 0;
  let textTableFloored150Dpi = 0;
  let skippedImages = 0;

  for (let pIdx = 0; pIdx < pages.length; pIdx += 1) {
    const page = pages[pIdx]!;
    const resources = doc.context.lookup(page.node.get(PDFName.of('Resources')));
    if (!(resources instanceof PDFDict)) continue;
    const discovered = collectImageEntriesFromResources({
      doc,
      resourcesObj: resources,
      pageIdx: pIdx,
      seenImageRefs,
      seenFormRefs,
    });
    if (discovered.length === 0) continue;
    const { width: pageWidthPt, height: pageHeightPt } = page.getSize();
    const pageWidthIn = Math.max(1, pageWidthPt / 72);
    const pageHeightIn = Math.max(1, pageHeightPt / 72);

    for (const entry of discovered) {
      const { stream } = entry;
      totalImages += 1;

      const width = getNumeric(doc, stream.dict.get(PDFName.of('Width')));
      const height = getNumeric(doc, stream.dict.get(PDFName.of('Height')));
      if (!width || !height || width <= 0 || height <= 0) { skippedImages += 1; continue; }

      const bpc = getNumeric(doc, stream.dict.get(PDFName.of('BitsPerComponent'))) ?? 8;
      const isMask = doc.context.lookup(stream.dict.get(PDFName.of('ImageMask'))) === PDFBool.True;
      const decoded = decodeSharpInput(doc, stream, width, height, bpc);
      if (!decoded) { skippedImages += 1; continue; }

      let sample: Awaited<ReturnType<typeof analyzeSharpImageClass>>;
      let targetDpi: number | null;
      let originalEffectiveDpi: number;
      let resized: ReturnType<typeof computeResampledDimensions>;
      let quality: number;
      let encoded: Buffer;
      try {
        sample = await analyzeSharpImageClass({
          input: decoded.input, width, height, bitsPerComponent: bpc,
          isImageMask: isMask, isIndexedColorSpace: decoded.isIndexed,
        });

        if (sample.imageClass === 'SKIP') { skippedImages += 1; continue; }
        if (sample.imageClass === 'LINE_ART') { lineArtKeptLossless += 1; continue; }

        targetDpi = resolveRungTargetDpi(sample.imageClass, rung);
        if (targetDpi === null) { skippedImages += 1; continue; }
        if (sample.imageClass === 'TEXT_OR_TABLE_RASTER' && targetDpi > rung.targetDpi) {
          textTableFloored150Dpi += 1;
        }

        originalEffectiveDpi = Math.round(Math.max(width / pageWidthIn, height / pageHeightIn));
        resized = computeResampledDimensions({
          pixelWidth: width, pixelHeight: height, effectiveDpi: originalEffectiveDpi, targetDpi,
        });
        quality = sample.imageClass === 'TEXT_OR_TABLE_RASTER'
          ? Math.max(85, rung.jpegQuality)
          : rung.jpegQuality;

        let pipeline = decoded.input.clone();
        if (resized.resized) {
          pipeline = pipeline.resize(resized.width, resized.height, { kernel: sharp.kernel.lanczos3 });
        }
        if (sample.channels === 1) pipeline = pipeline.grayscale();
        else pipeline = pipeline.toColorspace('srgb');

        encoded = await pipeline.jpeg({ quality, mozjpeg: true }).toBuffer();
      } catch {
        skippedImages += 1;
        continue;
      }

      const bytesBefore = stream.contents.byteLength;
      if (encoded.byteLength >= bytesBefore) { skippedImages += 1; continue; }

      const smaskRef = stream.dict.get(PDFName.of('SMask'));
      if (smaskRef && resized.resized) {
        const smaskObj = doc.context.lookup(smaskRef);
        if (smaskObj instanceof PDFRawStream) {
          const smW = getNumeric(doc, smaskObj.dict.get(PDFName.of('Width')));
          const smH = getNumeric(doc, smaskObj.dict.get(PDFName.of('Height')));
          const smBpc = getNumeric(doc, smaskObj.dict.get(PDFName.of('BitsPerComponent'))) ?? 8;
          const hasSmDecodeParms = smaskObj.dict.has(PDFName.of('DecodeParms'));
          if (
            smW === width &&
            smH === height &&
            smBpc === 8 &&
            !hasSmDecodeParms &&
            getFilterName(doc, smaskObj.dict) === '/FlateDecode'
          ) {
            try {
              const smRaw = zlib.inflateSync(smaskObj.contents);
              if (smRaw.byteLength >= width * height) {
                const smResized = await sharp(Buffer.from(smRaw.subarray(0, width * height)), { raw: { width, height, channels: 1 } })
                  .resize(resized.width, resized.height, { kernel: sharp.kernel.lanczos3 }).raw().toBuffer();
                const smDeflated = zlib.deflateSync(smResized, { level: 9 });
                const newSmaskDict = smaskObj.dict.clone(doc.context);
                newSmaskDict.set(PDFName.of('Width'), PDFNumber.of(resized.width));
                newSmaskDict.set(PDFName.of('Height'), PDFNumber.of(resized.height));
                newSmaskDict.set(PDFName.of('Length'), PDFNumber.of(smDeflated.byteLength));
                const newSmaskRef = doc.context.register(PDFRawStream.of(newSmaskDict, smDeflated));
                stream.dict.set(PDFName.of('SMask'), newSmaskRef);
              }
            } catch { /* skip SMask resize failure and keep original SMask */ }
          }
        }
      }

      stream.dict.set(PDFName.of('Width'), PDFNumber.of(resized.width));
      stream.dict.set(PDFName.of('Height'), PDFNumber.of(resized.height));
      stream.dict.set(PDFName.of('BitsPerComponent'), PDFNumber.of(8));
      stream.dict.set(PDFName.of('ColorSpace'), PDFName.of(sample.channels === 1 ? 'DeviceGray' : 'DeviceRGB'));
      stream.dict.delete(PDFName.of('Decode'));
      stream.dict.set(PDFName.of('Filter'), PDFName.of('DCTDecode'));
      stream.dict.delete(PDFName.of('DecodeParms'));
      stream.dict.set(PDFName.of('Length'), PDFNumber.of(encoded.byteLength));
      (stream as unknown as { contents: Uint8Array }).contents = encoded;

      downsampledImages += 1;
      replacedImages.push({
        page: pIdx + 1,
        objectName: entry.name.startsWith('/') ? entry.name : `/${entry.name}`,
        imageClass: sample.imageClass,
        originalPixelWidth: width,
        originalPixelHeight: height,
        originalEffectiveDpi,
        newPixelWidth: resized.width,
        newPixelHeight: resized.height,
        newEffectiveDpi: resized.targetEffectiveDpi,
        encoding: 'DCTDecode',
        quality,
        bytesBefore,
        bytesAfter: encoded.byteLength,
      });
    }
  }

  const pdfBytes = await doc.save({ useObjectStreams: true, addDefaultPage: false, updateFieldAppearances: false });
  return {
    pdfBytes,
    stats: {
      totalImages, downsampledImages, lineArtKeptLossless, textTableFloored150Dpi, skippedImages, replacedImages,
    },
  };
}
