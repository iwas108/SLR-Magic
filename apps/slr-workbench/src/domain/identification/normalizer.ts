export function stripUtf8Bom(text: string): string {
  return text.startsWith('\uFEFF') ? text.slice(1) : text;
}

export function normalizeDoi(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let cleaned = raw.trim().toLowerCase();
  cleaned = cleaned.replace(/^https?:\/\/(dx\.)?doi\.org\//, '');
  cleaned = cleaned.replace(/^doi:\s*/, '');
  cleaned = cleaned.replace(/[.,;\s/]+$/, '').trim();
  return cleaned.length > 0 ? cleaned : null;
}

export function isValidDoi(raw: string | null | undefined): boolean {
  if (!raw) return false;
  const norm = normalizeDoi(raw);
  if (!norm) return false;
  return /^10\.\d{4,9}\/\S+$/.test(norm);
}

export function normalizeTitle(raw: string | null | undefined): string {
  if (!raw) return '';
  let text = raw.toLowerCase();
  // Remove LaTeX command names (\textrm, \emph, etc.) while preserving inner text
  text = text.replace(/\\[a-z]+/g, ' ');
  // Remove math delimiters, braces, scripts, and non-alphanumerics
  text = text.replace(/[^a-z0-9]+/g, '');
  return text;
}

export function parseYear(
  raw: string | number | null | undefined
): number | null {
  if (raw === null || raw === undefined) return null;
  const str = String(raw).trim();
  if (!str) return null;
  const match = /\b(19\d{2}|20\d{2}|2100)\b/.exec(str);
  if (!match?.[1]) return null;
  return Number.parseInt(match[1], 10);
}

export function parseOptionalInt(
  raw: string | number | null | undefined
): number | null {
  if (raw === null || raw === undefined) return null;
  const str = String(raw).trim();
  if (!/^\d+$/.test(str)) return null;
  return Number.parseInt(str, 10);
}

export function extractIeeeArnumber(
  pdfLinkOrId: string | null | undefined
): string | null {
  if (!pdfLinkOrId) return null;
  const trimmed = pdfLinkOrId.trim();
  if (!trimmed) return null;
  const match = /arnumber=(\d+)/i.exec(trimmed);
  if (match?.[1]) {
    return match[1];
  }
  return trimmed;
}
