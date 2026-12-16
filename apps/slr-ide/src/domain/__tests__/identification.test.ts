import { describe, expect, it } from 'vitest';
import {
  assertBatchCounterInvariant,
  derivePrismaColumn,
} from '../identification/types';
import {
  extractIeeeArnumber,
  normalizeDoi,
  normalizeTitle,
  parseOptionalInt,
  parseYear,
  stripUtf8Bom,
} from '../identification/normalizer';
import {
  autoMapCsvColumns,
  detectCsvPreset,
  mapCsvRowToImportRow,
  parseRfc4180Csv,
} from '../identification/csv-parser';
import { parseBibtex, parseRis } from '../identification/ris-bibtex-parser';

describe('Identification normalizers and types', () => {
  it('derives PRISMA column from search arm and checks batch counter invariant', () => {
    expect(derivePrismaColumn('S1')).toBe('DATABASES');
    expect(derivePrismaColumn('S2')).toBe('DATABASES');
    expect(derivePrismaColumn('S1', 'Scopus')).toBe('DATABASES');
    expect(derivePrismaColumn('S1', 'Google Scholar')).toBe('OTHER_METHODS');
    expect(derivePrismaColumn('GS1', 'Google Scholar')).toBe('OTHER_METHODS');
    expect(derivePrismaColumn('GS2', 'Google Scholar')).toBe('OTHER_METHODS');
    expect(derivePrismaColumn('GS1')).toBe('OTHER_METHODS');
    expect(derivePrismaColumn('GS2')).toBe('OTHER_METHODS');
    expect(derivePrismaColumn('GS1', 'Scopus')).toBe('DATABASES');
    expect(derivePrismaColumn('BACKWARD_CITATION')).toBe('OTHER_METHODS');
    expect(derivePrismaColumn('MANUAL')).toBe('OTHER_METHODS');
    expect(
      assertBatchCounterInvariant({
        rowsInFile: 10,
        rowsInvalid: 1,
        rowsDupWithinFile: 2,
        rowsDupExisting: 3,
        rowsInserted: 4,
      })
    ).toBe(true);
    expect(
      assertBatchCounterInvariant({
        rowsInFile: 10,
        rowsInvalid: 1,
        rowsDupWithinFile: 2,
        rowsDupExisting: 3,
        rowsInserted: 3,
      })
    ).toBe(false);
  });

  it('normalizes DOIs, titles with LaTeX, years, ints, and IEEE arnumbers', () => {
    expect(stripUtf8Bom('\uFEFFTitle,DOI')).toBe('Title,DOI');
    expect(stripUtf8Bom('Title,DOI')).toBe('Title,DOI');
    expect(normalizeDoi(null)).toBeNull();
    expect(normalizeDoi('   ')).toBeNull();
    expect(normalizeDoi('https://doi.org/')).toBeNull();
    expect(normalizeDoi('https://doi.org/10.1109/ABC.2024.1.')).toBe(
      '10.1109/abc.2024.1'
    );
    expect(normalizeDoi('http://dx.doi.org/10.1016/J.COMPAG.2025.01;')).toBe(
      '10.1016/j.compag.2025.01'
    );
    expect(normalizeDoi('DOI: 10.1000/xyz/')).toBe('10.1000/xyz');
    expect(normalizeTitle(null)).toBe('');
    expect(normalizeTitle('Vehicle CO$_{\\textrm{2}}$ Emissions')).toBe(
      'vehicleco2emissions'
    );
    expect(
      normalizeTitle('Edge-Deployed Digital Twin: A Case Study (2025)!')
    ).toBe('edgedeployeddigitaltwinacasestudy2025');
    expect(parseYear(null)).toBeNull();
    expect(parseYear('   ')).toBeNull();
    expect(parseYear('no-year')).toBeNull();
    expect(parseYear('Published in 2024')).toBe(2024);
    expect(parseYear(2025)).toBe(2025);
    expect(parseOptionalInt(null)).toBeNull();
    expect(parseOptionalInt('abc')).toBeNull();
    expect(parseOptionalInt('42')).toBe(42);
    expect(extractIeeeArnumber(null)).toBeNull();
    expect(extractIeeeArnumber('   ')).toBeNull();
    expect(
      extractIeeeArnumber(
        'https://ieeexplore.ieee.org/stamp/stamp.jsp?tp=&arnumber=9876543'
      )
    ).toBe('9876543');
    expect(extractIeeeArnumber('112233')).toBe('112233');
  });
});

describe('RFC 4180 CSV parser, preset detection, and column mapping', () => {
  it('parses RFC 4180 CSV with BOM, embedded newlines, commas, and escaped quotes', () => {
    expect(parseRfc4180Csv('')).toEqual({ headers: [], rows: [] });
    expect(parseRfc4180Csv('   ')).toEqual({ headers: [], rows: [] });
    expect(parseRfc4180Csv('   \r\n  ')).toEqual({ headers: [], rows: [] });
    expect(parseRfc4180Csv('Title,Year\nPaper A,2024').rows).toHaveLength(1);

    const csv =
      '\uFEFFTitle,Abstract,Year,\r\n' +
      '"Digital Twin, Edge","Line 1\r\nLine ""2"" here",2024,ignored\r\n' +
      'Second Paper,Simple abstract\n' +
      '   \n';
    const parsed = parseRfc4180Csv(csv);
    expect(parsed.headers).toEqual(['Title', 'Abstract', 'Year', '']);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0]).toEqual({
      Title: 'Digital Twin, Edge',
      Abstract: 'Line 1\r\nLine "2" here',
      Year: '2024',
    });
    expect(parsed.rows[1]).toEqual({
      Title: 'Second Paper',
      Abstract: 'Simple abstract',
      Year: '',
    });
  });

  it('detects Scopus, IEEE Xplore, CAB Abstracts, Zotero, and generic CSV presets and maps rows', () => {
    expect(detectCsvPreset(['Document Title', 'IEEE Terms'])).toBe('IEEE_CSV');

    const scopusHeaders = [
      'Authors',
      'Author full names',
      'Title',
      'Year',
      'Source title',
      'Cited by',
      'DOI',
      'Abstract',
      'Author Keywords',
      'Index Keywords',
      'Document Type',
      'Source',
      'EID',
    ];
    expect(detectCsvPreset(scopusHeaders)).toBe('SCOPUS_CSV');
    const scopusMap = autoMapCsvColumns(scopusHeaders);
    expect(scopusMap.venue).toBe('Source title');
    expect(scopusMap.authors).toBe('Author full names');
    expect(mapCsvRowToImportRow({}, 1, scopusMap, 'SCOPUS_CSV').title).toBe('');

    const scopusRow = mapCsvRowToImportRow(
      {
        Authors: 'Smith J.',
        'Author full names': '',
        Title: 'Scopus Title',
        Year: '2024',
        'Source title': 'Computers in Industry',
        'Cited by': '7',
        DOI: '10.1016/j.compind.2024.01',
        Abstract: 'Abs',
        'Author Keywords': 'DT',
        'Index Keywords': 'Edge',
        'Document Type': 'Article',
        EID: '2-s2.0-123',
      },
      1,
      scopusMap,
      'SCOPUS_CSV'
    );
    expect(scopusRow.authors).toBe('Smith J.');
    expect(scopusRow.venue).toBe('Computers in Industry');

    const ieeeHeaders = [
      'Document Title',
      'Authors',
      'Publication Title',
      'Publication Year',
      'DOI',
      'PDF Link',
      'Abstract',
      'Author Keywords',
      'IEEE Terms',
      'Mesh_Terms',
      'Article Citation Count',
      'Document Identifier',
    ];
    expect(detectCsvPreset(ieeeHeaders)).toBe('IEEE_CSV');
    const ieeeMap = autoMapCsvColumns(ieeeHeaders);
    const ieeeRow = mapCsvRowToImportRow(
      {
        'Document Title': 'IEEE Edge Twin',
        Authors: 'Lee K.',
        'Publication Title': 'IEEE IoT Journal',
        'Publication Year': '2025',
        DOI: '10.1109/JIOT.2025.1',
        'PDF Link': 'https://ieeexplore.ieee.org/stamp.jsp?arnumber=7654321',
        Abstract: 'IEEE abs',
        'Author Keywords': 'IoT',
        'IEEE Terms': 'Edge computing',
        Mesh_Terms: 'Sensors',
        'Article Citation Count': '3',
        'Document Identifier': 'IEEE Journals',
      },
      1,
      ieeeMap,
      'IEEE_CSV'
    );
    expect(ieeeRow.dbRecordId).toBe('7654321');
    expect(ieeeRow.indexTerms).toBe('Edge computing; Sensors');
    expect(
      mapCsvRowToImportRow(
        { 'Document Title': 'IEEE Mesh Only', Mesh_Terms: 'Agri' },
        2,
        ieeeMap,
        'IEEE_CSV'
      ).indexTerms
    ).toBe('Agri');

    const cabHeaders = [
      'ID',
      'Title',
      'Authors',
      'Year',
      'Source',
      'DOI',
      'Abstract',
      'Keywords',
      'PubType',
    ];
    expect(detectCsvPreset(cabHeaders)).toBe('CAB_CSV');
    const cabMap = autoMapCsvColumns(cabHeaders);
    expect(cabMap.venue).toBe('Source');
    expect(cabMap.indexTerms).toBe('Keywords');
    expect(
      mapCsvRowToImportRow({ Title: 'CAB Title' }, 1, cabMap, 'CAB_CSV')
        .authorKeywords
    ).toBe('');

    const zoteroHeaders = ['Key', 'Item Type', 'Publication Title', 'Title'];
    expect(detectCsvPreset(zoteroHeaders)).toBe('ZOTERO_CSV');
    expect(autoMapCsvColumns(zoteroHeaders).dbRecordId).toBe('Key');

    const genericHeaders = ['my_title_col', 'journal_name', 'pub_year'];
    expect(detectCsvPreset(genericHeaders)).toBe('GENERIC_CSV');
    const genericMap = autoMapCsvColumns(genericHeaders);
    expect(genericMap.title).toBe('my_title_col');
    expect(genericMap.venue).toBe('journal_name');
    expect(genericMap.year).toBe('pub_year');
    expect(genericMap.doi).toBeNull();
  });
});

describe('RIS and BibTeX parsers', () => {
  it('parses RIS records and BibTeX entries with nested braces and comments', () => {
    const ris = [
      '\uFEFFER  - ',
      'TY  - JOUR',
      'TI  - ',
      'T1  - First RIS Paper on',
      '      Edge Digital Twins',
      'AU  - Doe, Jane',
      'AU  - ',
      'AU  - Smith, John',
      'PY  - 2024/05//',
      'DO  - 10.1000/ris.1',
      'KW  - Digital Twin',
      'KW  - Edge',
      'JO  - Journal of Systems',
      'AN  - WOS:0001',
      'TY  - CONF',
      'T1  - Second RIS Paper Without ER',
      'AB  - Abstract text',
      'ER  - ',
      'TY  - JOUR',
      'TI  - Trailing Unclosed Record',
    ].join('\n');
    const rows = parseRis(ris);
    expect(rows).toHaveLength(3);
    expect(rows[0]!.title).toBe('First RIS Paper on Edge Digital Twins');
    expect(rows[0]!.authors).toBe('Doe, Jane; Smith, John');
    expect(rows[0]!.indexTerms).toBe('Digital Twin; Edge');
    expect(rows[1]!.title).toBe('Second RIS Paper Without ER');
    expect(rows[2]!.title).toBe('Trailing Unclosed Record');

    const bib = `@article{smith2024edge, title={Edge {Digital Twin} for CO$_2$ Monitoring}, author="Smith, John and Doe, {Jane}", year=2024, journal="IEEE Internet of Things Journal", doi={10.1109/JIOT.2024.99}, keywords={digital twin, edge}, abstract="Quoted \\"inner\\" text", dangling_token_without_equals}\n@inproceedings{lee2025conf, title={Conference Twin}, booktitle={Proc. ICRA}, year={2025}}\n@misc{empty2026, author_keywords={kw}}`;
    const bibRows = parseBibtex(bib);
    expect(bibRows).toHaveLength(3);
    expect(bibRows[0]!.dbRecordId).toBe('smith2024edge');
    expect(bibRows[0]!.authors).toBe('Smith, John; Doe, {Jane}');
    expect(bibRows[0]!.year).toBe('2024');
    expect(bibRows[0]!.venue).toBe('IEEE Internet of Things Journal');
    expect(bibRows[1]!.venue).toBe('Proc. ICRA');
    expect(bibRows[2]!.title).toBe('');
    expect(bibRows[2]!.venue).toBe('');
  });
});
