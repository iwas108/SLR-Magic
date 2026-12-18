import { err, ok, type Result } from '@/domain/shared/result';

export interface QaRubricItem {
  readonly code: string;
  readonly title: string;
  readonly rubric: string;
  readonly fatal?: boolean;
  readonly minScore?: number;
  readonly maxScore?: number;
  readonly step?: number;
  readonly options?: ReadonlyArray<string>;
}

const QA_BLOCK_REGEX =
  /\*\*([A-Z][A-Z0-9_-]*-\d+|[A-Z]{1,6}\d+)\s+(.+?)\.\*\*\s*([\s\S]*?)(?=(?:\*\*(?:[A-Z][A-Z0-9_-]*-\d+|[A-Z]{1,6}\d+)\s|#|$))/gi;

export function parseQaRubricFromStage3Prompt(
  promptText?: string | null
): QaRubricItem[] {
  if (!promptText) {
    return [];
  }
  const items: QaRubricItem[] = [];
  const matches = promptText.matchAll(QA_BLOCK_REGEX);
  for (const match of matches) {
    const code = (match[1] ?? '').trim().toUpperCase();
    const title = (match[2] ?? '').trim();
    const rubric = (match[3] ?? '').trim();
    if (code && title) {
      items.push({ code, title, rubric });
    }
  }
  return items;
}

export function renderQaRubricIntoStage3Prompt(
  existingPrompt: string,
  items: ReadonlyArray<QaRubricItem>
): string {
  const renderedBlocks = items
    .map((item) => `**${item.code.trim()} ${item.title.trim()}.** ${item.rubric.trim()}`)
    .join('\n\n');

  const firstIdx = existingPrompt.search(/\*\*(?:[A-Z][A-Z0-9_-]*-\d+|[A-Z]{1,6}\d+)\s+/i);
  if (firstIdx >= 0) {
    const prefix = existingPrompt.slice(0, firstIdx).trimEnd();
    const afterFirst = existingPrompt.slice(firstIdx);
    const trailingHeadingMatch = /\n(?=#\s|##\s)/.exec(afterFirst);
    const suffix = trailingHeadingMatch ? afterFirst.slice(trailingHeadingMatch.index).trimStart() : '';
    const body = prefix ? `${prefix}\n\n${renderedBlocks}` : renderedBlocks;
    return suffix ? `${body}\n\n${suffix}` : body;
  }

  const trimmed = existingPrompt.trimEnd();
  if (!trimmed) {
    return `## Quality Appraisal Rubric\n\n${renderedBlocks}`;
  }
  return `${trimmed}\n\n## Quality Appraisal Rubric\n\n${renderedBlocks}`;
}

export function validateQaRubricItems(
  items: ReadonlyArray<QaRubricItem>
): Result<QaRubricItem[]> {
  const seen = new Set<string>();
  const normalized: QaRubricItem[] = [];
  for (const item of items) {
    const code = item.code.trim().toUpperCase();
    const title = item.title.trim();
    const rubric = item.rubric.trim();
    if (!code || !title || !rubric) {
      return err(
        'VALIDATION_ERROR',
        'Each QA rubric item requires a code, title, and evaluation rubric.'
      );
    }
    if (seen.has(code)) {
      return err('VALIDATION_ERROR', `Duplicate QA rubric code: ${code}.`);
    }
    seen.add(code);
    normalized.push({
      ...item,
      code,
      title,
      rubric,
    });
  }
  return ok(normalized);
}

/** Computes maximum possible QA total from Stage 3 schema or prompt rubric. */
export function computeQaMaxTotalFromProtocol(
  stage3Prompt?: string | null,
  stage3Schema?: Record<string, unknown> | null
): number | null {
  const props = (stage3Schema?.properties as Record<string, unknown> | undefined)
    ?.items as Record<string, unknown> | undefined;
  const itemProps = props?.properties as Record<string, unknown> | undefined;
  if (itemProps && typeof itemProps === 'object') {
    const entries = Object.values(itemProps);
    if (entries.length > 0) {
      let sum = 0;
      for (const rawItem of entries) {
        const scoreSchema = (
          (rawItem as Record<string, unknown> | null)?.properties as
            | Record<string, unknown>
            | undefined
        )?.score as Record<string, unknown> | undefined;
        const enumVals = Array.isArray(scoreSchema?.enum)
          ? scoreSchema.enum
              .map((v) => (typeof v === 'number' ? v : Number(v)))
              .filter(Number.isFinite)
          : [];
        if (enumVals.length > 0) {
          sum += Math.max(...enumVals);
        } else if (typeof scoreSchema?.maximum === 'number') {
          sum += scoreSchema.maximum;
        } else {
          sum += 1;
        }
      }
      if (sum > 0) return sum;
    }
  }
  const items = parseQaRubricFromStage3Prompt(stage3Prompt);
  if (items.length === 0) return null;
  let total = 0;
  for (const item of items) {
    total += item.maxScore ?? 1;
  }
  return total > 0 ? total : null;
}
