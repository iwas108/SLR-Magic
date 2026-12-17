export interface StrippedReasoningResult {
  readonly cleanedText: string;
  readonly reasoningTrace: string;
  readonly strippedChars: number;
}

export type JsonPayloadExtractionResult =
  | {
      readonly ok: true;
      readonly value: Record<string, unknown>;
      readonly jsonText: string;
      readonly reasoningTrace: string;
      readonly strippedChars: number;
    }
  | {
      readonly ok: false;
      readonly error: string;
      readonly cleanedText: string;
      readonly reasoningTrace: string;
      readonly strippedChars: number;
    };

const THINK_BLOCK_RE = /<think\b[^>]*>([\s\S]*?)<\/think>/gi;
const UNCLOSED_THINK_RE = /<think\b[^>]*>([\s\S]*)$/i;
const OUTER_FENCE_RE = /^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i;

/**
 * Removes `<think>...</think>` blocks and outer Markdown code fences while preserving
 * extracted reasoning traces for audit storage in `llm_proposals.rationale`.
 */
export function stripThinkingBlocks(raw: string): StrippedReasoningResult {
  const traces: string[] = [];
  let strippedChars = 0;

  let withoutClosed = raw.replace(THINK_BLOCK_RE, (fullMatch, inner: string) => {
    strippedChars += fullMatch.length;
    const trimmed = inner.trim();
    if (trimmed) traces.push(trimmed);
    return '\n';
  });

  const unclosedMatch = UNCLOSED_THINK_RE.exec(withoutClosed);
  if (unclosedMatch) {
    strippedChars += unclosedMatch[0].length;
    const trimmed = (unclosedMatch[1] ?? '').trim();
    if (trimmed) traces.push(trimmed);
    withoutClosed = withoutClosed.slice(0, unclosedMatch.index);
  }

  let cleaned = withoutClosed.trim();
  const fenceMatch = OUTER_FENCE_RE.exec(cleaned);
  if (fenceMatch && fenceMatch[1] !== undefined) {
    cleaned = fenceMatch[1].trim();
  }

  return {
    cleanedText: cleaned,
    reasoningTrace: traces.join('\n\n'),
    strippedChars,
  };
}

function findOutermostBalancedJsonObject(text: string): string | null {
  let startIdx = -1;
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      if (depth === 0) startIdx = i;
      depth += 1;
    } else if (ch === '}') {
      if (depth > 0) {
        depth -= 1;
        if (depth === 0 && startIdx !== -1) {
          return text.slice(startIdx, i + 1);
        }
      }
    }
  }
  return null;
}

/** Strips reasoning blocks and parses a JSON object from raw LLM output. */
export function extractJsonPayload(raw: string): JsonPayloadExtractionResult {
  const { cleanedText, reasoningTrace, strippedChars } = stripThinkingBlocks(raw);
  if (!cleanedText) {
    return {
      ok: false,
      error: 'Empty LLM output after stripping reasoning blocks.',
      cleanedText,
      reasoningTrace,
      strippedChars,
    };
  }

  const tryParseObject = (candidate: string): Record<string, unknown> | null => {
    const parsed: unknown = JSON.parse(candidate);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  };

  try {
    const direct = tryParseObject(cleanedText);
    if (direct) {
      return { ok: true, value: direct, jsonText: cleanedText, reasoningTrace, strippedChars };
    }
  } catch {
    // Fall through to balanced-brace recovery.
  }

  const candidate = findOutermostBalancedJsonObject(cleanedText);
  if (candidate) {
    try {
      const recovered = tryParseObject(candidate);
      if (recovered) {
        return { ok: true, value: recovered, jsonText: candidate, reasoningTrace, strippedChars };
      }
    } catch {
      // Fall through to error return.
    }
  }

  return {
    ok: false,
    error: 'Response did not contain a valid JSON object.',
    cleanedText,
    reasoningTrace,
    strippedChars,
  };
}
