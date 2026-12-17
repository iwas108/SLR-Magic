import sharp from 'sharp';
import type { LlmImageAttachment } from '@slr-magic/contracts';
import {
  selectVisionCandidatePages,
  VISION_JPEG_QUALITY,
  VISION_TARGET_MAX_DIM_PX,
  type VisionPageCandidateInput,
} from '@/domain/fulltext/vision-page-selector';
import { ok, type Result } from '@/domain/shared/result';

export interface NormalizedVisionJpeg {
  readonly buffer: Buffer;
  readonly base64Data: string;
  readonly width: number;
  readonly height: number;
  readonly mimeType: 'image/jpeg';
}

/** Resizes a rendered page image to fit <= 1280px max dimension and encodes as JPEG. */
export async function normalizeRenderedPageToJpeg(
  imageBuffer: Buffer,
  options?: { readonly maxDimensionPx?: number; readonly quality?: number }
): Promise<NormalizedVisionJpeg> {
  const maxDim = Math.min(
    VISION_TARGET_MAX_DIM_PX,
    Math.max(256, Math.round(options?.maxDimensionPx ?? VISION_TARGET_MAX_DIM_PX))
  );
  const quality = Math.min(95, Math.max(40, Math.round(options?.quality ?? VISION_JPEG_QUALITY)));

  const { data, info } = await sharp(imageBuffer)
    .rotate()
    .resize({
      width: maxDim,
      height: maxDim,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .jpeg({ quality, mozjpeg: false })
    .toBuffer({ resolveWithObject: true });

  return {
    buffer: data,
    base64Data: data.toString('base64'),
    width: info.width,
    height: info.height,
    mimeType: 'image/jpeg',
  };
}

/**
 * Selects up to 6 vision-worthy pages (when enabled) and normalizes each rendered
 * page image to <= 1280px JPEG using `sharp`.
 */
export async function prepareVisionPageAttachments(input: {
  readonly enabled: boolean;
  readonly modelId: string;
  readonly supportsVision?: boolean;
  readonly maxVisionPages?: number;
  readonly explicitPages?: readonly number[];
  readonly pages: readonly VisionPageCandidateInput[];
  readonly renderPageImage: (pageNumber: number) => Promise<Buffer>;
}): Promise<Result<readonly LlmImageAttachment[]>> {
  const selectionRes = selectVisionCandidatePages({
    enabled: input.enabled,
    modelId: input.modelId,
    supportsVision: input.supportsVision,
    maxVisionPages: input.maxVisionPages,
    explicitPages: input.explicitPages,
    pages: input.pages,
  });
  if (!selectionRes.ok) {
    return selectionRes;
  }

  const { selectedPageNumbers } = selectionRes.value;
  if (selectedPageNumbers.length === 0) {
    return ok([]);
  }

  const attachments: LlmImageAttachment[] = [];
  for (const pageNumber of selectedPageNumbers) {
    const rawBuffer = await input.renderPageImage(pageNumber);
    const normalized = await normalizeRenderedPageToJpeg(rawBuffer);
    attachments.push({
      pageNumber,
      mimeType: normalized.mimeType,
      base64Data: normalized.base64Data,
      width: normalized.width,
      height: normalized.height,
    });
  }

  return ok(attachments);
}
