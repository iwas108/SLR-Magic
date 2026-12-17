import zlib from 'node:zlib';
import type { Sharp } from 'sharp';
import {
  classifyPdfImageObject,
  type PdfImageClass,
} from '@/domain/fulltext/pdf-optimization';

export interface DecodedRasterSample {
  readonly imageClass: PdfImageClass;
  readonly channels: 1 | 3;
}

export function unfilterPngPredictor(
  raw: Uint8Array,
  width: number,
  channels: number,
  bitsPerComponent: number
): Uint8Array | null {
  if (bitsPerComponent !== 8) return null;
  const bpp = channels;
  const rowBytes = width * bpp;
  const stride = rowBytes + 1;
  if (raw.length % stride !== 0) return null;
  const height = raw.length / stride;
  const out = new Uint8Array(height * rowBytes);

  for (let y = 0; y < height; y += 1) {
    const filterType = raw[y * stride]!;
    const rowStart = y * stride + 1;
    const outStart = y * rowBytes;
    const prevStart = (y - 1) * rowBytes;
    for (let x = 0; x < rowBytes; x += 1) {
      const val = raw[rowStart + x]!;
      const left = x >= bpp ? out[outStart + x - bpp]! : 0;
      const up = y > 0 ? out[prevStart + x]! : 0;
      const upLeft = y > 0 && x >= bpp ? out[prevStart + x - bpp]! : 0;
      let recon = val;
      if (filterType === 1) recon = (val + left) & 0xff;
      else if (filterType === 2) recon = (val + up) & 0xff;
      else if (filterType === 3) recon = (val + ((left + up) >> 1)) & 0xff;
      else if (filterType === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - upLeft);
        const pr = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
        recon = (val + pr) & 0xff;
      } else if (filterType !== 0) {
        return null;
      }
      out[outStart + x] = recon;
    }
  }
  return out;
}

export async function analyzeSharpImageClass(params: {
  readonly input: Sharp;
  readonly width: number;
  readonly height: number;
  readonly bitsPerComponent: number;
  readonly isImageMask: boolean;
  readonly isIndexedColorSpace: boolean;
}): Promise<DecodedRasterSample> {
  const { data, info } = await params.input
    .clone()
    .resize({ width: Math.min(96, params.width), height: Math.min(96, params.height), fit: 'inside' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const ch = info.channels === 1 ? 1 : 3;
  const uniqueColors = new Set<number>();
  let edges = 0;
  let pairs = 0;
  const w = info.width;
  const h = info.height;

  const luma = (idx: number): number => {
    if (info.channels === 1) return data[idx] ?? 0;
    const r = data[idx] ?? 0;
    const g = data[idx + 1] ?? r;
    const b = data[idx + 2] ?? r;
    return (r * 77 + g * 150 + b * 29) >> 8;
  };

  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const idx = (y * w + x) * info.channels;
      if (info.channels === 1) {
        uniqueColors.add(1_000_000 + (data[idx] ?? 0));
      } else {
        const r = data[idx] ?? 0;
        const g = data[idx + 1] ?? r;
        const b = data[idx + 2] ?? r;
        if (r === g && g === b) {
          uniqueColors.add(1_000_000 + r);
        } else {
          const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
          uniqueColors.add(key);
        }
      }
      if (x + 1 < w) {
        const l1 = luma(idx);
        const l2 = luma(idx + info.channels);
        pairs += 1;
        if (Math.abs(l1 - l2) > 90 && (Math.min(l1, l2) < 70 || Math.max(l1, l2) > 190)) {
          edges += 1;
        }
      }
    }
  }

  const imageClass = classifyPdfImageObject({
    width: params.width,
    height: params.height,
    bitsPerComponent: params.bitsPerComponent,
    isImageMask: params.isImageMask,
    isIndexedColorSpace: params.isIndexedColorSpace,
    sampledUniqueColors: uniqueColors.size,
    highContrastTransitionRatio: pairs > 0 ? edges / pairs : 0,
  });

  return { imageClass, channels: ch };
}

export function tryDeflateIfSmaller(rawBytes: Uint8Array, currentCompressedSize: number): Uint8Array | null {
  const deflated = zlib.deflateSync(rawBytes, { level: 9 });
  return deflated.byteLength < currentCompressedSize ? deflated : null;
}
