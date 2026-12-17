import type { DuplicateCandidateUiDto } from '@/ui/types';

function cleanTsvCell(val: string | number | null | undefined): string {
  if (val === null || val === undefined) return '';
  const str = String(val).replace(/\r?\n/g, ' ').replace(/\t/g, ' ').trim();
  if (str.includes('"')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function generatePairTextSummary(
  candidate: DuplicateCandidateUiDto
): string {
  const pct = Math.round(candidate.similarityScore * 100);
  const a = candidate.recordA;
  const b = candidate.recordB;
  const provA = candidate.provenanceA;
  const provB = candidate.provenanceB;

  return [
    `=== CANDIDATE DUPLICATE PAIR (Similarity: ${pct}%) ===`,
    '',
    `--- RECORD A (Target / Retained) ---`,
    `ID: ${a.id}`,
    `Title: ${a.title}`,
    `Authors: ${a.authors || '—'}`,
    `Year: ${a.year ?? '—'}`,
    `DOI: ${a.doi || '—'}`,
    `Venue: ${a.venue || '—'}`,
    `Databases: ${provA.foundInDbs.join(', ') || '—'}`,
    `Search Arms: ${provA.searchArms.join(', ') || '—'}`,
    `Abstract:`,
    a.abstract || 'No abstract recorded.',
    '',
    `--- RECORD B (Candidate Duplicate) ---`,
    `ID: ${b.id}`,
    `Title: ${b.title}`,
    `Authors: ${b.authors || '—'}`,
    `Year: ${b.year ?? '—'}`,
    `DOI: ${b.doi || '—'}`,
    `Venue: ${b.venue || '—'}`,
    `Databases: ${provB.foundInDbs.join(', ') || '—'}`,
    `Search Arms: ${provB.searchArms.join(', ') || '—'}`,
    `Abstract:`,
    b.abstract || 'No abstract recorded.',
  ].join('\n');
}

export function generatePairTsv(candidate: DuplicateCandidateUiDto): string {
  const pct = `${Math.round(candidate.similarityScore * 100)}%`;
  const a = candidate.recordA;
  const b = candidate.recordB;
  const provA = candidate.provenanceA;
  const provB = candidate.provenanceB;

  const rows: ReadonlyArray<[string, string | number | null | undefined, string | number | null | undefined]> = [
    ['Similarity Score', pct, pct],
    ['Record ID', a.id, b.id],
    ['Title', a.title, b.title],
    ['Authors', a.authors, b.authors],
    ['Year', a.year, b.year],
    ['DOI', a.doi, b.doi],
    ['Venue', a.venue, b.venue],
    ['Databases', provA.foundInDbs.join(', '), provB.foundInDbs.join(', ')],
    ['Search Arms', provA.searchArms.join(', '), provB.searchArms.join(', ')],
    ['Abstract', a.abstract, b.abstract],
  ];

  const header = ['Field', 'Record A', 'Record B'].join('\t');
  const body = rows
    .map(([field, valA, valB]) =>
      [cleanTsvCell(field), cleanTsvCell(valA), cleanTsvCell(valB)].join('\t')
    )
    .join('\n');

  return `${header}\n${body}`;
}

export function generatePairJson(candidate: DuplicateCandidateUiDto): string {
  return JSON.stringify(
    {
      similarityScore: candidate.similarityScore,
      recordA: {
        id: candidate.recordA.id,
        title: candidate.recordA.title,
        authors: candidate.recordA.authors,
        year: candidate.recordA.year,
        doi: candidate.recordA.doi,
        venue: candidate.recordA.venue,
        abstract: candidate.recordA.abstract,
        provenance: candidate.provenanceA,
      },
      recordB: {
        id: candidate.recordB.id,
        title: candidate.recordB.title,
        authors: candidate.recordB.authors,
        year: candidate.recordB.year,
        doi: candidate.recordB.doi,
        venue: candidate.recordB.venue,
        abstract: candidate.recordB.abstract,
        provenance: candidate.provenanceB,
      },
    },
    null,
    2
  );
}
