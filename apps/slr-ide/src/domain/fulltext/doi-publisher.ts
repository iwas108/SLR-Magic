export const STATIC_DOI_PREFIX_PUBLISHERS: Readonly<Record<string, string>> = {
  '10.1109': 'IEEE',
  '10.1016': 'Elsevier',
  '10.1007': 'Springer Nature',
  '10.1038': 'Springer Nature',
  '10.1186': 'Springer Nature',
  '10.3390': 'MDPI',
  '10.1145': 'ACM',
  '10.1002': 'Wiley',
  '10.1111': 'Wiley',
  '10.1080': 'Taylor & Francis',
  '10.1177': 'SAGE',
  '10.1093': 'Oxford University Press',
  '10.1017': 'Cambridge University Press',
  '10.1088': 'IOP Publishing',
  '10.13031': 'ASABE',
  '10.1079': 'CABI',
  '10.1371': 'PLOS',
  '10.3389': 'Frontiers',
  '10.48550': 'arXiv',
  '10.5281': 'Zenodo',
};

export function extractDoiPrefix(doi: string | null | undefined): string | null {
  if (!doi || typeof doi !== 'string') return null;
  const clean = doi
    .trim()
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')
    .replace(/^doi:\s*/i, '');
  const match = clean.match(/^(10\.\d{4,9})(?:\/|$)/);
  return match && match[1] ? match[1] : null;
}

export function resolvePublisherFromDoi(
  doi: string | null | undefined,
  fallbackForMissing: string = 'Unknown'
): string {
  const prefix = extractDoiPrefix(doi);
  if (!prefix) return fallbackForMissing;
  const known = STATIC_DOI_PREFIX_PUBLISHERS[prefix];
  if (known) return known;
  return `Other (${prefix})`;
}

export function extractFirstAuthor(authors: string | null | undefined): string {
  if (!authors || typeof authors !== 'string') return '';
  const trimmed = authors.trim();
  if (!trimmed) return '';

  // Check if authors is a JSON array string
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const first = parsed[0];
        if (typeof first === 'string') return first.trim();
        if (first && typeof first === 'object' && typeof first.name === 'string') {
          return first.name.trim();
        }
      }
    } catch {
      // ignore JSON parse error and treat as plain text
    }
  }

  // Split by semicolon first, then newline, then " and "
  const splitSemicolon = trimmed.split(/;/)[0]?.trim();
  if (splitSemicolon && splitSemicolon !== trimmed) {
    return splitSemicolon;
  }

  const splitAnd = trimmed.split(/\s+and\s+/i)[0]?.trim();
  if (splitAnd && splitAnd !== trimmed) {
    return splitAnd;
  }

  // If contains commas, check if it's "Last, First, OtherAuthor" or "Last, First"
  const commaParts = trimmed.split(',').map((p) => p.trim()).filter(Boolean);
  if (commaParts.length >= 2) {
    return `${commaParts[0]}, ${commaParts[1]}`;
  }

  return trimmed;
}
