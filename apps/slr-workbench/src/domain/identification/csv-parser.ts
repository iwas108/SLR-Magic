import { extractIeeeArnumber, stripUtf8Bom } from './normalizer';
import type { ImportFormat, MappedImportRow } from './types';

export interface CsvColumnMapping {
  readonly title: string | null;
  readonly abstract: string | null;
  readonly authors: string | null;
  readonly year: string | null;
  readonly doi: string | null;
  readonly authorKeywords: string | null;
  readonly indexTerms: string | null;
  readonly venue: string | null;
  readonly documentType: string | null;
  readonly dbRecordId: string | null;
  readonly citationCount: string | null;
}

export interface ParsedCsvResult {
  readonly headers: ReadonlyArray<string>;
  readonly rows: ReadonlyArray<Record<string, string>>;
}

function detectDelimiter(text: string): ',' | '\t' | ';' {
  const firstLineEnd = text.search(/\r?\n/);
  const headerLine = firstLineEnd === -1 ? text : text.slice(0, firstLineEnd);
  let tabs = 0, semis = 0, commas = 0, inQ = false;
  for (let i = 0; i < headerLine.length; i += 1) {
    const ch = headerLine[i]!;
    if (ch === '"') inQ = !inQ;
    else if (!inQ) {
      if (ch === '\t') tabs += 1;
      else if (ch === ';') semis += 1;
      else if (ch === ',') commas += 1;
    }
  }
  if (tabs > commas && tabs >= semis && tabs > 0) return '\t';
  if (semis > commas && semis > 0) return ';';
  return ',';
}

export function parseRfc4180Csv(rawText: string): ParsedCsvResult {
  const text = stripUtf8Bom(rawText);
  const delimiter = detectDelimiter(text);
  const rawRecords: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          currentField += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"' && currentField.length === 0) {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') {
        i += 1;
      }
      currentRow.push(currentField);
      currentField = '';
      if (currentRow.length > 1 || currentRow[0]!.trim().length > 0) {
        rawRecords.push(currentRow);
      }
      currentRow = [];
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    if (currentRow.length > 1 || currentRow[0]!.trim().length > 0) {
      rawRecords.push(currentRow);
    }
  }

  if (rawRecords.length === 0) {
    return { headers: [], rows: [] };
  }

  const headers = rawRecords[0]!.map((h) => h.trim());
  const rows: Record<string, string>[] = [];

  for (let r = 1; r < rawRecords.length; r += 1) {
    const values = rawRecords[r]!;
    const record: Record<string, string> = {};
    for (let c = 0; c < headers.length; c += 1) {
      const header = headers[c]!;
      if (header) {
        record[header] = (values[c] ?? '').trim();
      }
    }
    rows.push(record);
  }

  return { headers, rows };
}

function normHeader(h: string): string {
  return h.trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
}

export function detectCsvPreset(headers: ReadonlyArray<string>): ImportFormat {
  const set = new Set(headers.map(normHeader));
  if (set.has('documenttitle') && (set.has('publicationtitle') || set.has('ieeeterms'))) {
    return 'IEEE_CSV';
  }
  if (set.has('eid') && set.has('sourcetitle')) {
    return 'SCOPUS_CSV';
  }
  if (set.has('pubtype') && set.has('id') && set.has('keywords')) {
    return 'CAB_CSV';
  }
  if (set.has('itemtype') && set.has('publicationtitle') && set.has('key')) {
    return 'ZOTERO_CSV';
  }
  return 'GENERIC_CSV';
}

const PRESET_CANDIDATES: Record<
  keyof CsvColumnMapping,
  ReadonlyArray<string>
> = {
  title: ['Document Title', 'Title', 'Article Title', 'Item Title'],
  abstract: ['Abstract', 'Abstract Note'],
  authors: ['Author full names', 'Authors', 'Author'],
  year: ['Publication Year', 'Year', 'Date'],
  doi: ['DOI'],
  authorKeywords: ['Author Keywords', 'Manual Tags'],
  indexTerms: ['Index Keywords', 'IEEE Terms', 'Keywords', 'Automatic Tags'],
  venue: ['Source title', 'Publication Title', 'Source', 'Journal', 'Journal/Book'],
  documentType: ['Document Type', 'Document Identifier', 'PubType', 'Item Type'],
  dbRecordId: ['EID', 'PDF Link', 'ID', 'Accession Number', 'Key', 'PMID', 'PMCID'],
  citationCount: ['Cited by', 'Article Citation Count', 'Times Cited'],
};

function findHeaderColumn(
  headers: ReadonlyArray<string>,
  exactCandidates: ReadonlyArray<string>,
  partialCandidates: ReadonlyArray<string>
): string | null {
  for (const cand of exactCandidates) {
    const targetNorm = normHeader(cand);
    const match = headers.find((h) => normHeader(h) === targetNorm);
    if (match) return match;
  }
  for (const cand of partialCandidates) {
    const targetNorm = normHeader(cand);
    const match = headers.find((h) => normHeader(h).includes(targetNorm));
    if (match) return match;
  }
  return null;
}

export function autoMapCsvColumns(
  headers: ReadonlyArray<string>,
  preset?: ImportFormat
): CsvColumnMapping {
  const activePreset = preset ?? detectCsvPreset(headers);

  if (activePreset === 'SCOPUS_CSV') {
    return {
      title: findHeaderColumn(headers, ['Title'], ['title']),
      abstract: findHeaderColumn(headers, ['Abstract'], ['abstract']),
      authors: findHeaderColumn(
        headers,
        ['Author full names', 'Authors'],
        ['author']
      ),
      year: findHeaderColumn(headers, ['Year'], ['year']),
      doi: findHeaderColumn(headers, ['DOI'], ['doi']),
      authorKeywords: findHeaderColumn(headers, ['Author Keywords'], []),
      indexTerms: findHeaderColumn(headers, ['Index Keywords'], []),
      venue: findHeaderColumn(headers, ['Source title'], []),
      documentType: findHeaderColumn(headers, ['Document Type'], []),
      dbRecordId: findHeaderColumn(headers, ['EID'], []),
      citationCount: findHeaderColumn(headers, ['Cited by'], []),
    };
  }

  if (activePreset === 'IEEE_CSV') {
    return {
      title: findHeaderColumn(headers, ['Document Title', 'Title'], ['title']),
      abstract: findHeaderColumn(headers, ['Abstract'], ['abstract']),
      authors: findHeaderColumn(headers, ['Authors'], ['author']),
      year: findHeaderColumn(headers, ['Publication Year', 'Year'], ['year']),
      doi: findHeaderColumn(headers, ['DOI'], ['doi']),
      authorKeywords: findHeaderColumn(headers, ['Author Keywords'], []),
      indexTerms: findHeaderColumn(headers, ['IEEE Terms'], []),
      venue: findHeaderColumn(headers, ['Publication Title'], []),
      documentType: findHeaderColumn(headers, ['Document Identifier'], []),
      dbRecordId: findHeaderColumn(headers, ['PDF Link', 'AR Number'], []),
      citationCount: findHeaderColumn(headers, ['Article Citation Count'], []),
    };
  }

  if (activePreset === 'CAB_CSV') {
    return {
      title: findHeaderColumn(headers, ['Title'], ['title']),
      abstract: findHeaderColumn(headers, ['Abstract'], ['abstract']),
      authors: findHeaderColumn(headers, ['Authors', 'Author'], ['author']),
      year: findHeaderColumn(headers, ['Year'], ['year']),
      doi: findHeaderColumn(headers, ['DOI'], ['doi']),
      authorKeywords: null,
      indexTerms: findHeaderColumn(headers, ['Keywords'], []),
      venue: findHeaderColumn(headers, ['Source'], []),
      documentType: findHeaderColumn(headers, ['PubType'], []),
      dbRecordId: findHeaderColumn(headers, ['ID'], []),
      citationCount: null,
    };
  }

  return {
    title: findHeaderColumn(headers, PRESET_CANDIDATES.title, ['title']),
    abstract: findHeaderColumn(
      headers,
      PRESET_CANDIDATES.abstract,
      ['abstract']
    ),
    authors: findHeaderColumn(headers, PRESET_CANDIDATES.authors, ['author']),
    year: findHeaderColumn(headers, PRESET_CANDIDATES.year, ['year']),
    doi: findHeaderColumn(headers, PRESET_CANDIDATES.doi, ['doi']),
    authorKeywords: findHeaderColumn(
      headers,
      PRESET_CANDIDATES.authorKeywords,
      []
    ),
    indexTerms: findHeaderColumn(headers, PRESET_CANDIDATES.indexTerms, []),
    venue: findHeaderColumn(headers, PRESET_CANDIDATES.venue, ['journal']),
    documentType: findHeaderColumn(headers, PRESET_CANDIDATES.documentType, []),
    dbRecordId: findHeaderColumn(headers, PRESET_CANDIDATES.dbRecordId, []),
    citationCount: findHeaderColumn(
      headers,
      PRESET_CANDIDATES.citationCount,
      []
    ),
  };
}

export function mapCsvRowToImportRow(
  rawRow: Readonly<Record<string, string>>,
  rowIndex: number,
  mapping: CsvColumnMapping,
  format: ImportFormat
): MappedImportRow {
  const getVal = (col: string | null): string =>
    col ? (rawRow[col] ?? '').trim() : '';

  let authors = getVal(mapping.authors);
  if (!authors && rawRow['Authors']) {
    authors = rawRow['Authors'].trim();
  }

  let indexTerms = getVal(mapping.indexTerms);
  if (format === 'IEEE_CSV' && rawRow['Mesh_Terms']?.trim()) {
    const mesh = rawRow['Mesh_Terms'].trim();
    indexTerms = indexTerms ? `${indexTerms}; ${mesh}` : mesh;
  }

  let dbRecordId = getVal(mapping.dbRecordId);
  if (format === 'IEEE_CSV' && dbRecordId) {
    dbRecordId = extractIeeeArnumber(dbRecordId)!;
  }

  return {
    rowIndex,
    title: getVal(mapping.title),
    abstract: getVal(mapping.abstract),
    authors,
    year: getVal(mapping.year),
    doi: getVal(mapping.doi),
    authorKeywords: getVal(mapping.authorKeywords),
    indexTerms,
    venue: getVal(mapping.venue),
    documentType: getVal(mapping.documentType),
    dbRecordId,
    citationCount: getVal(mapping.citationCount),
    rawRow,
  };
}
