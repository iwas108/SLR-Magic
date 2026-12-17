/**
 * LaTeX normalizer for quote verification.
 * Normalises LaTeX syntax in abstracts and quotes before matching:
 * - strips $ delimiters
 * - converts \\text{…} and \\mathrm{…} to their inner content
 * - drops other backslash commands
 */
export function normalizeLatex(text: string): string {
  let out = text;
  // Convert \text{…} and \mathrm{…} to their inner content (supporting nested formatting)
  while (/\\(?:text|mathrm|mathbf|textbf|mathit|textit)\{([^{}]+)\}/.test(out)) {
    out = out.replace(/\\(?:text|mathrm|mathbf|textbf|mathit|textit)\{([^{}]+)\}/g, '$1');
  }
  // Strip any other LaTeX backslash commands (e.g. \alpha, \times, \, etc.)
  out = out.replace(/\\[a-zA-Z]+(?:\s*\{[^{}]*\})?/g, ' ');
  out = out.replace(/\\[^a-zA-Z\s]/g, ' ');
  // Strip $ delimiters
  out = out.replace(/\$/g, '');
  return out;
}
