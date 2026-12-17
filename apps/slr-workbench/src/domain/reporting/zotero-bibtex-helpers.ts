const SURNAME_PARTICLES = new Set([
  'van', 'von', 'de', 'del', 'della', 'der', 'den', 'da', 'dos', 'das',
  'di', 'du', 'la', 'le', 'st.', 'saint', 'al-', 'el-',
]);

export const LOCAL_PATH_PATTERNS: readonly RegExp[] = [
  /(?:^|[\s"'`(=,;[{/])([A-Za-z]:(?:\\{1,2}|\/)[^\s"'`,;\]})<>|]{2,})/,
  /(?:^|[\s"'`(=,;[{])(\\\\[A-Za-z0-9_.-]+\\[A-Za-z0-9_.$ -]+)/,
  /\bfile:\/\/\//i,
  /(?:^|[\s"'`(=,;[{])(\/(?:Users|home|root|var|tmp|private|etc|opt|mnt|Volumes|srv|usr|Library)\/[^\s"'`,;\]})<>]+)/,
];

export const BIBTEX_SAFE_TEXT_LEAK_PATTERNS: readonly RegExp[] = [
  /(?:^|[\s"'`(=,;[{])([A-Za-z]:(?:\\{1,2}|\/)[^\s"'`,;\]})<>|]{2,})/,
  /(?:^|[\s"'`(=,;[{])(\\\\[A-Za-z0-9_.-]+\\[A-Za-z0-9_.$ -]+)/,
  /\bfile:\/\/\//i,
  /(?:^|[\s"'`(=,;[{])(\/(?:Users|home|Volumes)\/[^\s"'`,;\]})<>]+)/,
];

export function escapeLatexText(raw: string): string {
  const collapsed = raw.replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim();
  let out = '';
  for (const ch of collapsed) {
    if (ch === '\\') out += '\\textbackslash{}';
    else if (ch === '{') out += '\\{';
    else if (ch === '}') out += '\\}';
    else if (ch === '%') out += '\\%';
    else if (ch === '&') out += '\\&';
    else if (ch === '$') out += '\\$';
    else if (ch === '#') out += '\\#';
    else if (ch === '_') out += '\\_';
    else if (ch === '~') out += '\\textasciitilde{}';
    else if (ch === '^') out += '\\textasciicircum{}';
    else out += ch;
  }
  return out;
}

export function sanitizeVerbatimBibtexValue(raw: string): string {
  const collapsed = raw.replace(/[\r\n\t]+/g, ' ').trim();
  let depth = 0;
  let out = '';
  for (const ch of collapsed) {
    if (ch === '{') {
      depth += 1;
      out += ch;
    } else if (ch === '}') {
      if (depth > 0) {
        depth -= 1;
        out += ch;
      }
    } else {
      out += ch;
    }
  }
  while (depth > 0) {
    const idx = out.lastIndexOf('{');
    out = out.slice(0, idx) + out.slice(idx + 1);
    depth -= 1;
  }
  return out;
}

export function isSafeHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!/^https?:\/\/\S+$/i.test(trimmed)) return false;
  return !LOCAL_PATH_PATTERNS.some((re) => re.test(trimmed));
}

function splitAuthorSegments(cleaned: string): string[] {
  if (cleaned.includes(';')) {
    return cleaned.split(';').map((s) => s.trim()).filter(Boolean);
  }
  if (/\s+(?:and|&)\s+/i.test(cleaned)) {
    return cleaned.split(/\s+(?:and|&)\s+/i).map((s) => s.trim()).filter(Boolean);
  }
  if (cleaned.includes(',')) {
    const segs = cleaned.split(',').map((s) => s.trim()).filter(Boolean);
    const isPairedInitials =
      segs.length >= 4 &&
      segs.length % 2 === 0 &&
      segs.every((seg, i) =>
        i % 2 === 0
          ? !/\s/.test(seg)
          : /^(?:[A-Z]\.?(?:\s*[A-Z]\.?)*|[A-Z][a-z]+)$/.test(seg)
      );
    if (isPairedInitials) {
      const paired: string[] = [];
      for (let i = 0; i < segs.length; i += 2) {
        paired.push(`${segs[i]}, ${segs[i + 1]}`);
      }
      return paired;
    }
    if (segs.length >= 2 && segs.every((s) => s.split(/\s+/).length >= 2)) {
      return segs;
    }
    return [cleaned];
  }
  return [cleaned];
}

function normalizeSingleAuthor(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.includes(',')) {
    const parts = trimmed.split(',').map((p) => p.trim()).filter(Boolean);
    return escapeLatexText(parts.join(', '));
  }
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  if (tokens.length === 1) {
    return `{${escapeLatexText(tokens[0]!)}}`;
  }
  const last = tokens[tokens.length - 1]!;
  const first = tokens[0]!;
  const isScopusInitials =
    /^(?:[A-Z]\.)+(?:-[A-Z]\.)?$/.test(last) ||
    (/^[A-Z]{1,3}$/.test(last) && /[a-z]/.test(first));
  if (isScopusInitials) {
    const surname = tokens.slice(0, -1).join(' ');
    return escapeLatexText(`${surname}, ${last}`);
  }
  let splitIdx = tokens.length - 1;
  while (splitIdx > 1 && SURNAME_PARTICLES.has(tokens[splitIdx - 1]!.toLowerCase())) {
    splitIdx -= 1;
  }
  const given = tokens.slice(0, splitIdx).join(' ');
  const surname = tokens.slice(splitIdx).join(' ');
  return escapeLatexText(`${surname}, ${given}`);
}

export function formatBibtexAuthors(rawAuthors: string): string {
  const cleaned = rawAuthors.replace(/\s*\(\d{5,}\)/g, '').trim();
  if (!cleaned) return '';
  return splitAuthorSegments(cleaned).map(normalizeSingleAuthor).join(' and ');
}

export function detectBibtexEntryType(input: {
  readonly documentType?: string | null;
  readonly rawEntryType?: string | null;
  readonly rawRisType?: string | null;
  readonly venue?: string | null;
}): 'article' | 'inproceedings' {
  const docSignals = [input.documentType, input.rawEntryType, input.rawRisType]
    .map((v) => v?.trim() ?? '')
    .filter(Boolean)
    .join(' ');

  if (/\b(conferences?|inproceedings|proceedings|symposiums?|workshops?|cpaper|conf|conferencepaper)\b/i.test(docSignals)) {
    return 'inproceedings';
  }
  if (/\b(journals?|magazines?|jour|ejour|mgzn|journalarticle|magazinearticle|journal-article)\b/i.test(docSignals)) {
    return 'article';
  }

  const venue = input.venue?.trim() ?? '';
  if (
    /\b(proceedings|proc\.|conference|conf\.|symposium|symp\.|workshop|congress|colloquium|summit|annual\s+meeting|international\s+convention)\b/i.test(venue) ||
    /\b(lecture\s+notes\s+in\s+(?:computer\s+science|electrical\s+engineering|networks|mechanical\s+engineering)|ifac-papersonline|procedia\s+(?:computer\s+science|cirp|manufacturing|engineering)|ceur\s+workshop|iop\s+conf\.|aip\s+conf\.|journal\s+of\s+physics:\s*conference\s+series|ieee\/rsj)\b/i.test(venue) ||
    /^(?:19|20)\d{2}\s+(?:ieee|acm|ifac|asme|sae|spie|international)\b/i.test(venue)
  ) {
    return 'inproceedings';
  }
  return 'article';
}
