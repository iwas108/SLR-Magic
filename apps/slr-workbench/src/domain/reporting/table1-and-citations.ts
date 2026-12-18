import type { PortablePaperRecordV2 } from '@slr-magic/contracts';

export interface Table1StudyRow {
  readonly id: string;
  readonly title: string;
  readonly authors: readonly string[];
  readonly year: number | null;
  readonly venue: string | null;
  readonly doi: string | null;
  readonly arm?: string;
  readonly qaBand?: string | null;
  readonly qaTotal?: number | null;
  readonly provenance?: string;
  readonly extracted?: Readonly<Record<string, unknown>>;
}

function csvCell(val: string): string {
  return /[",\r\n]/.test(val) ? `"${val.replaceAll('"', '""')}"` : val;
}

function formatAuthorShort(authors: readonly string[], year: number | null): string {
  const first = authors[0]?.trim() || 'Unknown';
  const suffix = authors.length > 1 ? ' et al.' : '';
  return `${first}${suffix} (${year ?? 'n.d.'})`;
}

function formatExtractedVal(raw: unknown): string {
  if (raw === null || raw === undefined) return 'NR';
  if (Array.isArray(raw)) return raw.length > 0 ? raw.map(String).join('; ') : 'NR';
  if (typeof raw === 'boolean') return raw ? 'Yes' : 'No';
  return String(raw);
}

export function toTable1RowsFromPortable(records: readonly PortablePaperRecordV2[]): Table1StudyRow[] {
  return records
    .filter((r) => r.finalDecision.toUpperCase() === 'INCLUDE')
    .map((r) => ({
      id: r.id,
      title: r.title,
      authors: r.authors,
      year: r.year,
      venue: r.venue,
      doi: r.canonicalDoi,
      provenance: r.provenanceBadge,
      extracted: r.extracted,
    }));
}

export function generateTable1Markdown(
  studies: readonly Table1StudyRow[],
  extraFieldKeys: readonly string[] = [],
): string {
  const headers = ['Study', 'Title', 'Venue', 'DOI', 'QA', 'Provenance', ...extraFieldKeys];
  const sep = headers.map(() => ':---');
  const rows = studies.map((s) => {
    const qaText = s.qaTotal !== null && s.qaTotal !== undefined
      ? `${s.qaTotal}${s.qaBand ? ` (${s.qaBand})` : ''}`
      : (s.qaBand ?? '—');
    const cols = [
      formatAuthorShort(s.authors, s.year),
      s.title.replaceAll('|', '\\|'),
      (s.venue ?? '—').replaceAll('|', '\\|'),
      s.doi ?? '—',
      qaText,
      s.provenance ?? '—',
      ...extraFieldKeys.map((k) => formatExtractedVal(s.extracted?.[k]).replaceAll('|', '\\|')),
    ];
    return `| ${cols.join(' | ')} |`;
  });
  return [
    '# Table 1: Characteristics of Included Studies',
    '',
    `| ${headers.join(' | ')} |`,
    `| ${sep.join(' | ')} |`,
    ...rows,
    '',
  ].join('\n');
}

export function generateTable1Csv(
  studies: readonly Table1StudyRow[],
  extraFieldKeys: readonly string[] = [],
): string {
  const headers = ['Study_ID', 'Authors_Year', 'Title', 'Year', 'Venue', 'DOI', 'Arm', 'QA_Total', 'QA_Band', 'Provenance', ...extraFieldKeys];
  const lines = [
    headers.map(csvCell).join(','),
    ...studies.map((s) =>
      [
        s.id,
        formatAuthorShort(s.authors, s.year),
        s.title,
        s.year !== null ? String(s.year) : '',
        s.venue ?? '',
        s.doi ?? '',
        s.arm ?? '',
        s.qaTotal !== null && s.qaTotal !== undefined ? String(s.qaTotal) : '',
        s.qaBand ?? '',
        s.provenance ?? '',
        ...extraFieldKeys.map((k) => formatExtractedVal(s.extracted?.[k])),
      ]
        .map(csvCell)
        .join(','),
    ),
  ];
  return `${lines.join('\r\n')}\r\n`;
}

export function generateIncludedStudiesRis(studies: readonly Table1StudyRow[]): string {
  return studies
    .map((s) => {
      const lines = ['TY  - JOUR', `ID  - ${s.id}`, `TI  - ${s.title}`];
      for (const author of s.authors) {
        if (author.trim()) lines.push(`AU  - ${author.trim()}`);
      }
      if (s.year !== null) lines.push(`PY  - ${s.year}`);
      if (s.venue) lines.push(`JO  - ${s.venue}`);
      if (s.doi) lines.push(`DO  - ${s.doi}`);
      if (s.provenance) lines.push(`N1  - Provenance: ${s.provenance}`);
      lines.push('ER  - ');
      return lines.join('\r\n');
    })
    .join('\r\n');
}

function splitAuthorNameForCsl(raw: string): { family: string; given?: string } {
  const trimmed = raw.trim();
  if (trimmed.includes(',')) {
    const [family, given] = trimmed.split(',').map((p) => p.trim());
    return given ? { family: family || trimmed, given } : { family: family || trimmed };
  }
  const parts = trimmed.split(/\s+/);
  if (parts.length <= 1) return { family: trimmed };
  const family = parts[parts.length - 1]!;
  const given = parts.slice(0, -1).join(' ');
  return { family, given };
}

export function generateIncludedStudiesCslJson(studies: readonly Table1StudyRow[]): string {
  const items = studies.map((s) => ({
    id: s.id,
    type: 'article-journal',
    title: s.title,
    author: s.authors.filter((a) => a.trim()).map(splitAuthorNameForCsl),
    ...(s.year !== null ? { issued: { 'date-parts': [[s.year]] } } : {}),
    ...(s.venue ? { 'container-title': s.venue } : {}),
    ...(s.doi ? { DOI: s.doi } : {}),
  }));
  return JSON.stringify(items, null, 2);
}
