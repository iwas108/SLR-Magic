const LIGATURE_MAP: ReadonlyArray<readonly [RegExp, string]> = [
  [/\uFB00/g, 'ff'], [/\uFB01/g, 'fi'], [/\uFB02/g, 'fl'],
  [/\uFB03/g, 'ffi'], [/\uFB04/g, 'ffl'], [/\uFB05/g, 'ft'], [/\uFB06/g, 'st'],
  [/\u0D75/g, 'ff'],
];

export function normalizeTextForQuoteMatch(raw: string): string {
  let out = raw.replace(/\u00BC/g, '=').replace(/\u00AD/g, '');
  out = out.normalize('NFKC');
  for (const [pattern, replacement] of LIGATURE_MAP) {
    out = out.replace(pattern, replacement);
  }
  out = out
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/(\p{L})-\s+(\p{Ll})/gu, '$1$2')
    .replace(/-\r?\n\s*/g, '')
    .replace(/(\p{L})-(?=\p{L})/gu, '$1')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
  return out;
}

export function toCompactMatchString(str: string): string {
  const pre = str.replace(/\u00BC/g, '=').replace(/\u00AD/g, '').normalize('NFKC');
  return pre.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
}

export function extractWordTokens(normalizedText: string): readonly string[] {
  const cleaned = normalizedText
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .trim();
  if (!cleaned) return [];
  return cleaned.split(/\s+/);
}

export function computeQuoteTokenSetRatio(
  normalizedQuote: string,
  normalizedSource: string
): number {
  const quoteTokens = extractWordTokens(normalizedQuote);
  const sourceTokens = extractWordTokens(normalizedSource);
  if (quoteTokens.length === 0 || sourceTokens.length === 0) return 0;
  const sourceSet = new Set(sourceTokens);
  let matched = 0;
  for (const token of quoteTokens) {
    if (sourceSet.has(token)) matched += 1;
  }
  return Math.round((matched / quoteTokens.length) * 10000) / 10000;
}
