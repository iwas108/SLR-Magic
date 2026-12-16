import { err, ok, type Result } from '../shared/result';

export const DEFAULT_MAX_VISION_PAGES = 6;
export const HARD_MAX_VISION_PAGES = 6;
export const VISION_TARGET_MAX_DIM_PX = 1280;
export const VISION_JPEG_QUALITY = 82;

export interface VisionPageCandidateInput {
  readonly pageNumber: number;
  readonly text: string;
  readonly tableCount?: number;
  readonly hasFigures?: boolean;
}

export type VisionSelectionReason =
  | 'EXPLICIT_SELECTION'
  | 'LOW_TEXT_DENSITY_SCANNED'
  | 'TABLE_CONTENT'
  | 'FIGURE_CONTENT';

export interface VisionCandidateSelection {
  readonly selectedPageNumbers: readonly number[];
  readonly reasonsByPage: Readonly<Record<number, VisionSelectionReason>>;
}

const VISION_MODEL_TOKENS = [
  'qwen2.5vl',
  'qwen2.5-vl',
  'qwen3-vl',
  'gemma3',
  'gemma-3',
  'llava',
  'minicpm-v',
  'pixtral',
  'internvl',
  'llama3.2-vision',
  'gpt-4o',
  'gpt-4.1',
  'claude-3',
  'claude-4',
  'gemini',
] as const;

/** Checks whether a model supports multimodal image inputs. */
export function isVisionCapableModel(input: {
  readonly modelId: string;
  readonly supportsVision?: boolean;
}): boolean {
  if (typeof input.supportsVision === 'boolean') {
    return input.supportsVision;
  }
  const norm = input.modelId.trim().toLowerCase();
  return VISION_MODEL_TOKENS.some((tok) => norm.includes(tok));
}

function classifyPagePriority(page: VisionPageCandidateInput): {
  readonly priority: number;
  readonly reason: VisionSelectionReason | null;
} {
  const trimmed = page.text.trim();
  if (trimmed.length < 180) {
    return { priority: 3, reason: 'LOW_TEXT_DENSITY_SCANNED' };
  }
  if (
    (page.tableCount !== undefined && page.tableCount > 0) ||
    /\btable\s+\d+\b/i.test(trimmed)
  ) {
    return { priority: 2, reason: 'TABLE_CONTENT' };
  }
  if (
    page.hasFigures === true ||
    /\b(?:fig\.|figure|architecture|diagram)\s*\d*\b/i.test(trimmed)
  ) {
    return { priority: 1, reason: 'FIGURE_CONTENT' };
  }
  return { priority: 0, reason: null };
}

/**
 * Selects up to `maxVisionPages` (hard cap 6) candidate pages for Phase 3B opt-in vision.
 * Disabled by default; returns an empty selection unless `enabled: true`.
 */
export function selectVisionCandidatePages(input: {
  readonly enabled: boolean;
  readonly modelId: string;
  readonly supportsVision?: boolean;
  readonly maxVisionPages?: number;
  readonly explicitPages?: readonly number[];
  readonly pages: readonly VisionPageCandidateInput[];
}): Result<VisionCandidateSelection> {
  if (!input.enabled) {
    return ok({ selectedPageNumbers: [], reasonsByPage: {} });
  }
  if (!isVisionCapableModel({ modelId: input.modelId, supportsVision: input.supportsVision })) {
    return err(
      'VALIDATION_ERROR',
      `Model "${input.modelId}" is not marked as vision-capable for Phase 3B image rendering.`
    );
  }

  const limit = Math.min(
    HARD_MAX_VISION_PAGES,
    Math.max(
      1,
      Math.round(
        input.maxVisionPages !== undefined
          ? input.maxVisionPages
          : DEFAULT_MAX_VISION_PAGES
      )
    )
  );
  const availablePages = new Set(input.pages.map((p) => p.pageNumber));
  const reasonsByPage: Record<number, VisionSelectionReason> = {};

  if (input.explicitPages && input.explicitPages.length > 0) {
    const selected = [...new Set(input.explicitPages)]
      .filter((p) => availablePages.has(p))
      .slice(0, limit)
      .sort((a, b) => a - b);
    for (const p of selected) {
      reasonsByPage[p] = 'EXPLICIT_SELECTION';
    }
    return ok({ selectedPageNumbers: selected, reasonsByPage });
  }

  const scored = input.pages
    .map((page) => ({
      pageNumber: page.pageNumber,
      ...classifyPagePriority(page),
    }))
    .filter((entry): entry is { pageNumber: number; priority: number; reason: VisionSelectionReason } => entry.priority > 0 && entry.reason !== null)
    .sort((a, b) =>
      b.priority !== a.priority ? b.priority - a.priority : a.pageNumber - b.pageNumber
    )
    .slice(0, limit);

  const selectedPageNumbers = scored
    .map((s) => {
      reasonsByPage[s.pageNumber] = s.reason;
      return s.pageNumber;
    })
    .sort((a, b) => a - b);

  return ok({ selectedPageNumbers, reasonsByPage });
}
