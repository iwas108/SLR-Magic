/**
 * Truncates any quote exceeding `maxWords` (default 40 per D39 / M5.52 §4.4)
 * and appends " [truncated]".
 */
export function truncateQuoteToWordLimit(quote: string, maxWords = 40): {
  readonly text: string;
  readonly truncated: boolean;
} {
  const trimmed = quote.trim();
  if (!trimmed) return { text: '', truncated: false };
  const words = trimmed.split(/\s+/);
  if (words.length <= maxWords) {
    return { text: trimmed, truncated: false };
  }
  return {
    text: `${words.slice(0, maxWords).join(' ')} [truncated]`,
    truncated: true,
  };
}
