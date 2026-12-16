import type { ZoteroExportScope } from './zotero-bibtex';

export interface ZoteroMissingPdfItem {
  readonly shortId: string;
  readonly recordId: string;
  readonly year: number | null;
  readonly title: string;
  readonly reason: string;
}

export interface ZoteroMissingDoiItem {
  readonly shortId: string;
  readonly recordId: string;
  readonly year: number | null;
  readonly title: string;
}

export interface ZoteroExportReadmeInput {
  readonly projectName: string;
  readonly exportTimestamp: string;
  readonly protocolSemver: string;
  readonly scope: ZoteroExportScope;
  readonly bibFileName: string;
  readonly totalReports: number;
  readonly primaryCount: number;
  readonly companionCount: number;
  readonly includedCount: number;
  readonly excludedAssessedCount: number;
  readonly pdfsBundledCount: number;
  readonly missingPdfs: ReadonlyArray<ZoteroMissingPdfItem>;
  readonly missingDois: ReadonlyArray<ZoteroMissingDoiItem>;
}

export const ZOTERO_LICENSE_NOTICE =
  "The PDFs are licensed full texts for the researcher's personal library. Do not redistribute or deposit them.";

export function generateZoteroExportReadme(input: ZoteroExportReadmeInput): string {
  const isIncludedScope = input.scope === 'included';
  const scopeLabel = isIncludedScope
    ? 'Included reports'
    : 'All full-text-assessed records (BibTeX only)';

  const lines: string[] = [
    `SLR-Workbench Zotero Export`,
    `===========================`,
    ``,
    `Project: ${input.projectName}`,
    `Exported: ${input.exportTimestamp}`,
    `Protocol version: v${input.protocolSemver}`,
    `Scope: ${scopeLabel}`,
    `BibTeX file: ${input.bibFileName} (UTF-8, LaTeX-escaped)`,
    ``,
    `LICENSE NOTICE`,
    `--------------`,
    ZOTERO_LICENSE_NOTICE,
    ``,
    `HOW TO IMPORT INTO ZOTERO`,
    `-------------------------`,
  ];

  if (isIncludedScope) {
    lines.push(
      `1. Extract this ZIP archive to a temporary folder so ${input.bibFileName} and pdfs/ are in the same directory.`,
      `2. In Zotero: File -> Import -> ${input.bibFileName} -> "Copy files to the Zotero storage folder".`,
      `3. Zotero/Better BibTeX may re-key entries on import; each record's Short ID is preserved in keywords (SLR-included; <Short_ID>; <PRIMARY|COMPANION>) and Record ID in note.`
    );
  } else {
    lines.push(
      `1. Extract ${input.bibFileName} from this ZIP archive.`,
      `2. In Zotero: File -> Import -> ${input.bibFileName}.`,
      `3. Note: Full-text PDFs are omitted from the full-text-assessed export to stay below the 4 GiB ZIP32 archive ceiling.`
    );
  }

  lines.push(
    ``,
    `SUMMARY COUNTS`,
    `--------------`,
    `- Total BibTeX entries: ${input.totalReports}`,
    `- Included reports: ${input.includedCount} (${input.primaryCount} primary, ${input.companionCount} companion)`
  );
  if (!isIncludedScope) {
    lines.push(`- Stage 2 excluded (full-text assessed): ${input.excludedAssessedCount}`);
  }
  lines.push(
    `- PDFs bundled in pdfs/: ${input.pdfsBundledCount}`,
    `- Reports without a PDF: ${input.missingPdfs.length}`,
    `- Reports without a DOI: ${input.missingDois.length}`,
    ``
  );

  if (isIncludedScope) {
    lines.push(`REPORTS WITHOUT A PDF (${input.missingPdfs.length})`, `-----------------------`);
    if (input.missingPdfs.length === 0) {
      lines.push(`None.`);
    } else {
      for (const m of input.missingPdfs) {
        lines.push(`- ${m.shortId} | ${m.recordId} | ${m.year ?? 'n.d.'} | ${m.title} — ${m.reason}`);
      }
    }
    lines.push(``);
  } else {
    lines.push(
      `REPORTS WITHOUT A PDF`,
      `---------------------`,
      `PDFs intentionally omitted in full-text-assessed (BibTeX only) export.`,
      ``
    );
  }

  lines.push(`REPORTS WITHOUT A DOI (${input.missingDois.length})`, `-----------------------`);
  if (input.missingDois.length === 0) {
    lines.push(`None.`);
  } else {
    for (const m of input.missingDois) {
      lines.push(`- ${m.shortId} | ${m.recordId} | ${m.year ?? 'n.d.'} | ${m.title}`);
    }
  }
  lines.push(``);

  return lines.join('\n');
}
