import {
  BIBTEX_SAFE_TEXT_LEAK_PATTERNS,
  detectBibtexEntryType,
  escapeLatexText,
  formatBibtexAuthors,
  isSafeHttpUrl,
  sanitizeVerbatimBibtexValue,
} from './zotero-bibtex-helpers';

export {
  detectBibtexEntryType,
  escapeLatexText,
  formatBibtexAuthors,
  isSafeHttpUrl,
  sanitizeVerbatimBibtexValue,
};

export type ZoteroExportScope = 'included' | 'assessed';

export interface ZoteroSupplementaryBibMetadata {
  readonly volume: string | null;
  readonly number: string | null;
  readonly pages: string | null;
  readonly url: string | null;
  readonly rawEntryType: string | null;
  readonly rawRisType: string | null;
}

export interface ZoteroBibEntryInput {
  readonly recordId: string;
  readonly shortId: string;
  readonly scope: ZoteroExportScope;
  readonly isIncluded: boolean;
  readonly reportRole: 'PRIMARY' | 'COMPANION';
  readonly primaryStudyRecordId: string | null;
  readonly primaryExclusionCode?: string | null;
  readonly title: string;
  readonly authors: string;
  readonly year: number | null;
  readonly venue: string;
  readonly documentType: string;
  readonly doi: string | null;
  readonly abstract: string;
  readonly supplementary: ZoteroSupplementaryBibMetadata;
  readonly bundledPdfRelPath: string | null;
}

function firstNonEmpty(
  rawRows: ReadonlyArray<Readonly<Record<string, string>>>,
  keys: readonly string[]
): string | null {
  for (const row of rawRows) {
    for (const k of keys) {
      const val = row[k]?.trim();
      if (val) return val;
    }
  }
  return null;
}

function normalizePages(raw: string): string {
  return raw.replace(/\s*[–—-]\s*/g, '--');
}

export function extractSupplementaryBibMetadata(
  rawRows: ReadonlyArray<Readonly<Record<string, string>>>
): ZoteroSupplementaryBibMetadata {
  const volume = firstNonEmpty(rawRows, ['Volume', 'volume', 'VL']);
  const number = firstNonEmpty(rawRows, ['Issue', 'issue', 'Number', 'number', 'IS']);

  let pages = firstNonEmpty(rawRows, ['Pages', 'pages']);
  if (pages) {
    pages = normalizePages(pages);
  } else {
    const start = firstNonEmpty(rawRows, ['Page start', 'Start Page', 'page_start', 'start_page', 'SP']);
    const end = firstNonEmpty(rawRows, ['Page end', 'End Page', 'page_end', 'end_page', 'EP']);
    if (start && end && start !== end) {
      pages = `${start}--${end}`;
    } else if (start) {
      pages = start;
    } else {
      pages = firstNonEmpty(rawRows, ['Art. No.', 'art_no', 'Article Number']);
    }
  }

  let url: string | null = null;
  for (const row of rawRows) {
    for (const k of ['url', 'URL', 'Url', 'UR', 'Link', 'link', 'PDF Link', 'pdf_link']) {
      const val = row[k]?.trim();
      if (val && isSafeHttpUrl(val)) {
        url = val;
        break;
      }
    }
    if (url) break;
  }

  return {
    volume,
    number,
    pages,
    url,
    rawEntryType: firstNonEmpty(rawRows, ['entryType']),
    rawRisType: firstNonEmpty(rawRows, ['TY']),
  };
}

export function resolveBibtexUrl(normalizedDoi: string | null, storedUrl: string | null): string | null {
  if (normalizedDoi) return `https://doi.org/${normalizedDoi}`;
  if (storedUrl && isSafeHttpUrl(storedUrl)) return storedUrl;
  return null;
}

export function assertNoLocalPathsInBibtex(text: string): void {
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*file\s*=/.test(line) && !/^\s*file\s*=\s*\{pdfs\/[A-Za-z0-9_-]+\.pdf\},?$/.test(line)) {
      throw new Error('Security violation: invalid or absolute PDF file path detected in Zotero export.');
    }
  }
  for (const re of BIBTEX_SAFE_TEXT_LEAK_PATTERNS) {
    if (re.test(text)) {
      throw new Error('Security violation: local absolute path detected in Zotero export.');
    }
  }
}

export function renderZoteroBibtex(entries: ReadonlyArray<ZoteroBibEntryInput>): string {
  const usedKeys = new Set<string>();
  const blocks: string[] = [];

  for (const entry of entries) {
    const baseKey = entry.shortId.replace(/[^A-Za-z0-9_-]/g, '') || 'record';
    let key = baseKey;
    let suffix = 2;
    while (usedKeys.has(key)) {
      key = `${baseKey}-${suffix}`;
      suffix += 1;
    }
    usedKeys.add(key);

    const entryType = detectBibtexEntryType({
      documentType: entry.documentType,
      rawEntryType: entry.supplementary.rawEntryType,
      rawRisType: entry.supplementary.rawRisType,
      venue: entry.venue,
    });

    const fields: Array<[string, string]> = [];
    fields.push(['title', escapeLatexText(entry.title)]);

    const formattedAuthors = formatBibtexAuthors(entry.authors);
    if (formattedAuthors) fields.push(['author', formattedAuthors]);
    if (entry.year !== null) fields.push(['year', String(entry.year)]);

    if (entry.venue.trim()) {
      fields.push([entryType === 'inproceedings' ? 'booktitle' : 'journal', escapeLatexText(entry.venue)]);
    }
    if (entry.supplementary.volume) fields.push(['volume', escapeLatexText(entry.supplementary.volume)]);
    if (entry.supplementary.number) fields.push(['number', escapeLatexText(entry.supplementary.number)]);
    if (entry.supplementary.pages) fields.push(['pages', escapeLatexText(entry.supplementary.pages)]);
    if (entry.doi) fields.push(['doi', sanitizeVerbatimBibtexValue(entry.doi)]);

    const resolvedUrl = resolveBibtexUrl(entry.doi, entry.supplementary.url);
    if (resolvedUrl) fields.push(['url', sanitizeVerbatimBibtexValue(resolvedUrl)]);
    if (entry.abstract.trim()) fields.push(['abstract', escapeLatexText(entry.abstract)]);

    const keywords = entry.isIncluded
      ? `SLR-included; ${entry.shortId}; ${entry.reportRole}`
      : `SLR-fulltext-excluded; ${entry.shortId}; ${entry.primaryExclusionCode && entry.primaryExclusionCode !== 'NONE' ? entry.primaryExclusionCode : 'EXCLUDED'}`;
    fields.push(['keywords', escapeLatexText(keywords)]);

    const note =
      entry.reportRole === 'COMPANION' && entry.primaryStudyRecordId
        ? `SLR-Workbench record ${entry.recordId}; Companion of ${entry.primaryStudyRecordId.slice(-8)}`
        : `SLR-Workbench record ${entry.recordId}`;
    fields.push(['note', escapeLatexText(note)]);

    if (entry.bundledPdfRelPath) {
      fields.push(['file', sanitizeVerbatimBibtexValue(entry.bundledPdfRelPath)]);
    }

    const lines = fields.map(([k, v]) => `  ${k} = {${v}}`);
    blocks.push(`@${entryType}{${key},\n${lines.join(',\n')}\n}`);
  }

  return blocks.length > 0 ? `${blocks.join('\n\n')}\n` : '';
}
