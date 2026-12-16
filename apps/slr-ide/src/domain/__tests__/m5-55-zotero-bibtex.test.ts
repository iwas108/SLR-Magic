import { describe, expect, it } from 'vitest';
import {
  assertNoLocalPathsInBibtex,
  detectBibtexEntryType,
  escapeLatexText,
  extractSupplementaryBibMetadata,
  formatBibtexAuthors,
  isSafeHttpUrl,
  renderZoteroBibtex,
  resolveBibtexUrl,
  sanitizeVerbatimBibtexValue,
} from '../reporting/zotero-bibtex';
import { generateZoteroExportReadme, ZOTERO_LICENSE_NOTICE } from '../reporting/zotero-export-readme';

describe('M5.55 zotero-bibtex domain', () => {
  it('escapes LaTeX special chars and collapses whitespace while preserving UTF-8', () => {
    expect(escapeLatexText('A\\B {C} 50% & $10 #1 _x ~y ^z\r\n\tMüller')).toBe(
      'A\\textbackslash{}B \\{C\\} 50\\% \\& \\$10 \\#1 \\_x \\textasciitilde{}y \\textasciicircum{}z Müller'
    );
  });

  it('sanitizes verbatim BibTeX values without escaping DOI/URL characters', () => {
    expect(sanitizeVerbatimBibtexValue('10.1016/j.compag_2026%01&2\n')).toBe('10.1016/j.compag_2026%01&2');
    expect(sanitizeVerbatimBibtexValue('a{b}c}d{e')).toBe('a{b}cde');
    expect(sanitizeVerbatimBibtexValue('a{{b')).toBe('ab');
  });

  it('validates safe HTTP(S) URLs and rejects local paths', () => {
    expect(isSafeHttpUrl('https://doi.org/10.1109/123')).toBe(true);
    expect(isSafeHttpUrl('http://example.org/paper')).toBe(true);
    expect(isSafeHttpUrl('file:///C:/pdfs/a.pdf')).toBe(false);
    expect(isSafeHttpUrl('C:\\Users\\user\\a.pdf')).toBe(false);
    expect(isSafeHttpUrl('https://example.org/C:\\local')).toBe(false);
  });

  it('formats authors across Scopus, IEEE, Crossref, RIS, particles, and corporate names', () => {
    expect(formatBibtexAuthors('')).toBe('');
    expect(formatBibtexAuthors('Smith, John (57201234567); Doe, Jane (57198765432)')).toBe(
      'Smith, John and Doe, Jane'
    );
    expect(formatBibtexAuthors('Jan van der Berg and Maria de la Cruz & IEEE')).toBe(
      'van der Berg, Jan and de la Cruz, Maria and {IEEE}'
    );
    expect(formatBibtexAuthors('Smith J.A.; De Silva B.')).toBe('Smith, J.A. and De Silva, B.');
    expect(formatBibtexAuthors('Smith J')).toBe('Smith, J');
    expect(formatBibtexAuthors('Smith, J., Doe, J.M.')).toBe('Smith, J. and Doe, J.M.');
    expect(formatBibtexAuthors('John Smith, Jane Doe')).toBe('Smith, John and Doe, Jane');
    expect(formatBibtexAuthors('Smith, Jr., John')).toBe('Smith, Jr., John');
    expect(formatBibtexAuthors('García, José')).toBe('García, José');
    expect(formatBibtexAuthors('Smith, J., X')).toBe('Smith, J., X');
    expect(formatBibtexAuthors('Alice')).toBe('{Alice}');
  });

  it('detects @inproceedings vs @article accurately with false-positive guards', () => {
    expect(detectBibtexEntryType({ documentType: 'Conference Paper', venue: 'Computers' })).toBe('inproceedings');
    expect(detectBibtexEntryType({ rawEntryType: 'inproceedings', venue: '' })).toBe('inproceedings');
    expect(detectBibtexEntryType({ rawRisType: 'CONF', venue: '' })).toBe('inproceedings');
    expect(detectBibtexEntryType({ documentType: 'IEEE Journals', venue: 'Proc. IEEE' })).toBe('article');
    expect(detectBibtexEntryType({ documentType: 'Article', venue: '2025 IEEE International Conference on Robotics' })).toBe('inproceedings');
    expect(detectBibtexEntryType({ documentType: '', venue: 'Lecture Notes in Computer Science' })).toBe('inproceedings');
    expect(detectBibtexEntryType({ documentType: 'Article', venue: 'Case Studies in Thermal Engineering' })).toBe('article');
    expect(detectBibtexEntryType({})).toBe('article');
  });

  it('extracts supplementary metadata, resolves URLs, and rejects local paths', () => {
    const meta1 = extractSupplementaryBibMetadata([
      {
        Volume: '12',
        Issue: '3',
        Pages: '101–115',
        Link: 'file:///C:/Users/me/paper.pdf',
        entryType: 'article',
        TY: 'JOUR',
      },
      { URL: 'https://ieeexplore.ieee.org/document/999' },
    ]);
    expect(meta1).toEqual({
      volume: '12',
      number: '3',
      pages: '101--115',
      url: 'https://ieeexplore.ieee.org/document/999',
      rawEntryType: 'article',
      rawRisType: 'JOUR',
    });

    const meta2 = extractSupplementaryBibMetadata([{ 'Page start': '40', 'Page end': '52' }]);
    expect(meta2.pages).toBe('40--52');

    const meta3 = extractSupplementaryBibMetadata([{ SP: '10', EP: '10' }]);
    expect(meta3.pages).toBe('10');

    const meta4 = extractSupplementaryBibMetadata([{ 'Art. No.': '108245' }]);
    expect(meta4.pages).toBe('108245');

    expect(resolveBibtexUrl('10.1016/j.compag.2026.01', 'https://other.example/x')).toBe(
      'https://doi.org/10.1016/j.compag.2026.01'
    );
    expect(resolveBibtexUrl(null, 'https://other.example/x')).toBe('https://other.example/x');
    expect(resolveBibtexUrl(null, 'file:///C:/bad.pdf')).toBeNull();
  });

  it('renders BibTeX entries for primary, companion, and assessed-excluded records with unique keys', () => {
    expect(renderZoteroBibtex([])).toBe('');

    const bib = renderZoteroBibtex([
      {
        recordId: '01M5EY8ES6TPZEVH61PRIMARY1',
        shortId: 'PRIMARY1',
        scope: 'included',
        isIncluded: true,
        reportRole: 'PRIMARY',
        primaryStudyRecordId: null,
        title: 'Edge Twin & Control_100%',
        authors: 'Smith, Alice; Bob Jones',
        year: 2026,
        venue: 'Computers and Electronics in Agriculture',
        documentType: 'Article',
        doi: '10.1016/j.compag_2026.1',
        abstract: 'Line 1\nLine 2',
        supplementary: { volume: '220', number: '1', pages: '1--12', url: null, rawEntryType: null, rawRisType: null },
        bundledPdfRelPath: 'pdfs/PRIMARY1.pdf',
      },
      {
        recordId: '01M5EY8ES6TPZEVH61GNJBP4CP',
        shortId: 'GNJBP4CP',
        scope: 'included',
        isIncluded: true,
        reportRole: 'COMPANION',
        primaryStudyRecordId: '01M5EY8ES6TPZEVH61PRIMARY1',
        title: 'Companion Workshop Note',
        authors: '',
        year: null,
        venue: '2025 IEEE Workshop on Twins',
        documentType: 'Conference Paper',
        doi: null,
        abstract: '',
        supplementary: { volume: null, number: null, pages: null, url: 'https://example.org/comp', rawEntryType: null, rawRisType: null },
        bundledPdfRelPath: null,
      },
      {
        recordId: '01M5EY8ES6TPZEVH61GNJBP4CP-dup',
        shortId: '!!!',
        scope: 'assessed',
        isIncluded: false,
        reportRole: 'PRIMARY',
        primaryStudyRecordId: null,
        primaryExclusionCode: 'EC-4',
        title: 'Excluded Study',
        authors: 'Doe, J.',
        year: 2024,
        venue: '',
        documentType: '',
        doi: null,
        abstract: '',
        supplementary: { volume: null, number: null, pages: null, url: null, rawEntryType: null, rawRisType: null },
        bundledPdfRelPath: null,
      },
      {
        recordId: '01M5EY8ES6TPZEVH61EXCL0002',
        shortId: '!!!',
        scope: 'assessed',
        isIncluded: false,
        reportRole: 'PRIMARY',
        primaryStudyRecordId: null,
        primaryExclusionCode: 'NONE',
        title: 'Excluded Study 2',
        authors: 'Doe, K.',
        year: 2024,
        venue: '',
        documentType: '',
        doi: null,
        abstract: '',
        supplementary: { volume: null, number: null, pages: null, url: null, rawEntryType: null, rawRisType: null },
        bundledPdfRelPath: null,
      },
    ]);

    expect(bib).toContain('@article{PRIMARY1,');
    expect(bib).toContain('title = {Edge Twin \\& Control\\_100\\%}');
    expect(bib).toContain('author = {Smith, Alice and Jones, Bob}');
    expect(bib).toContain('doi = {10.1016/j.compag_2026.1}');
    expect(bib).toContain('url = {https://doi.org/10.1016/j.compag_2026.1}');
    expect(bib).toContain('file = {pdfs/PRIMARY1.pdf}');
    expect(bib).toContain('@inproceedings{GNJBP4CP,');
    expect(bib).toContain('booktitle = {2025 IEEE Workshop on Twins}');
    expect(bib).toContain('keywords = {SLR-included; GNJBP4CP; COMPANION}');
    expect(bib).toContain('note = {SLR-Workbench record 01M5EY8ES6TPZEVH61GNJBP4CP; Companion of PRIMARY1}');
    expect(bib).toContain('@article{record,');
    expect(bib).toContain('keywords = {SLR-fulltext-excluded; !!!; EC-4}');
    expect(bib).toContain('@article{record-2,');
    expect(bib).toContain('keywords = {SLR-fulltext-excluded; !!!; EXCLUDED}');
    assertNoLocalPathsInBibtex(bib);

    expect(() => assertNoLocalPathsInBibtex('abstract = {Deployed on /opt/ros/humble with /var/log/twin telemetry.}')).not.toThrow();
    expect(() => assertNoLocalPathsInBibtex('  file = {/tmp/secret.pdf}')).toThrow(/Security violation/);
    expect(() => assertNoLocalPathsInBibtex('file = {C:\\Users\\aditya\\paper.pdf}')).toThrow(/Security violation/);
    expect(() => assertNoLocalPathsInBibtex('url = {/Users/aditya/paper.pdf}')).toThrow(/Security violation/);
  });

  it('generates README.txt for included and assessed scopes with license notice and missing lists', () => {
    const readmeInc = generateZoteroExportReadme({
      projectName: 'Edge Twins',
      exportTimestamp: '2026-12-01T18:00:00.000Z',
      protocolSemver: '2.3.0',
      scope: 'included',
      bibFileName: 'included.bib',
      totalReports: 2,
      primaryCount: 1,
      companionCount: 1,
      includedCount: 2,
      excludedAssessedCount: 0,
      pdfsBundledCount: 1,
      missingPdfs: [{ shortId: 'GNJBP4CP', recordId: 'rec-2', year: null, title: 'Comp', reason: 'no PDF attached' }],
      missingDois: [{ shortId: 'GNJBP4CP', recordId: 'rec-2', year: null, title: 'Comp' }],
    });
    expect(readmeInc).toContain(ZOTERO_LICENSE_NOTICE);
    expect(readmeInc).toContain('File -> Import -> included.bib -> "Copy files to the Zotero storage folder"');
    expect(readmeInc).toContain('REPORTS WITHOUT A PDF (1)');
    expect(readmeInc).toContain('- GNJBP4CP | rec-2 | n.d. | Comp — no PDF attached');
    expect(readmeInc).toContain('REPORTS WITHOUT A DOI (1)');

    const readmeEmpty = generateZoteroExportReadme({
      projectName: 'Edge Twins',
      exportTimestamp: '2026-12-01T18:00:00.000Z',
      protocolSemver: '2.3.0',
      scope: 'included',
      bibFileName: 'included.bib',
      totalReports: 1,
      primaryCount: 1,
      companionCount: 0,
      includedCount: 1,
      excludedAssessedCount: 0,
      pdfsBundledCount: 1,
      missingPdfs: [],
      missingDois: [],
    });
    expect(readmeEmpty).toContain('REPORTS WITHOUT A PDF (0)\n-----------------------\nNone.');
    expect(readmeEmpty).toContain('REPORTS WITHOUT A DOI (0)\n-----------------------\nNone.');

    const readmeAssessed = generateZoteroExportReadme({
      projectName: 'Edge Twins',
      exportTimestamp: '2026-12-01T18:00:00.000Z',
      protocolSemver: '2.3.0',
      scope: 'assessed',
      bibFileName: 'fulltext_assessed.bib',
      totalReports: 5,
      primaryCount: 1,
      companionCount: 1,
      includedCount: 2,
      excludedAssessedCount: 3,
      pdfsBundledCount: 0,
      missingPdfs: [],
      missingDois: [],
    });
    expect(readmeAssessed).toContain('Stage 2 excluded (full-text assessed): 3');
    expect(readmeAssessed).toContain('PDFs intentionally omitted in full-text-assessed (BibTeX only) export.');
  });
});
