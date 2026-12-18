import type { Prisma2020FlowMetrics } from './types';

export interface PrismaChecklistInput {
  readonly projectName: string;
  readonly protocolSemver: string;
  readonly hasFrozenProtocol: boolean;
  readonly metrics: Prisma2020FlowMetrics;
  readonly codedStudiesCount: number;
  readonly humanVerifiedCount: number;
  readonly hasValidationRun: boolean;
}

export interface PrismaChecklistRow {
  readonly item: string;
  readonly section: string;
  readonly topic: string;
  readonly status: 'Reported' | 'Partial' | 'Not Reported';
  readonly evidenceNote: string;
}

function csvCell(val: string): string {
  return /[",\r\n]/.test(val) ? `"${val.replaceAll('"', '""')}"` : val;
}

export function buildPrisma2020ChecklistRows(input: PrismaChecklistInput): PrismaChecklistRow[] {
  const m = input.metrics;
  const hasDb = m.databasesSearchedCount > 0;
  const hasScreening = m.stage1Screened > 0;
  const hasFt = m.fulltextReportsAssessed > 0;
  const hasIncluded = m.totalStudiesIncluded > 0;
  const hasCoded = input.codedStudiesCount > 0;

  return [
    { item: '1', section: 'Title', topic: 'Title', status: 'Reported', evidenceNote: input.projectName },
    { item: '2', section: 'Abstract', topic: 'Abstract', status: 'Partial', evidenceNote: 'Structured summary derived in study exports' },
    { item: '3', section: 'Introduction', topic: 'Rationale', status: input.hasFrozenProtocol ? 'Reported' : 'Partial', evidenceNote: `Protocol v${input.protocolSemver}` },
    { item: '4', section: 'Introduction', topic: 'Objectives', status: input.hasFrozenProtocol ? 'Reported' : 'Partial', evidenceNote: 'Research questions stored in frozen protocol' },
    { item: '5', section: 'Methods', topic: 'Eligibility criteria', status: input.hasFrozenProtocol ? 'Reported' : 'Partial', evidenceNote: 'IC/EC criteria defined in protocol' },
    { item: '6', section: 'Methods', topic: 'Information sources', status: hasDb ? 'Reported' : 'Not Reported', evidenceNote: `${m.databasesSearchedCount} database source(s); ${m.otherMethodsRecordsIdentified} other-method record(s)` },
    { item: '7', section: 'Methods', topic: 'Search strategy', status: hasDb ? 'Reported' : 'Not Reported', evidenceNote: 'Logged in search_and_import_log.csv' },
    { item: '8', section: 'Methods', topic: 'Selection process', status: hasScreening ? 'Reported' : 'Not Reported', evidenceNote: `Stage 1 screened n=${m.stage1Screened}; Stage 2 assessed n=${m.fulltextReportsAssessed}` },
    { item: '9', section: 'Methods', topic: 'Data collection process', status: hasCoded ? 'Reported' : 'Not Reported', evidenceNote: `HITL extraction with verbatim quote grounding (${input.humanVerifiedCount} human-verified)` },
    { item: '10a', section: 'Methods', topic: 'Data items (outcomes)', status: hasCoded ? 'Reported' : 'Partial', evidenceNote: 'Typed codebook schema exported in protocol files' },
    { item: '10b', section: 'Methods', topic: 'Data items (other variables)', status: hasCoded ? 'Reported' : 'Partial', evidenceNote: 'Codebook fields & enum definitions recorded' },
    { item: '11', section: 'Methods', topic: 'Study risk of bias assessment', status: hasFt ? 'Reported' : 'Partial', evidenceNote: 'Stage 3 QA rubric scoring recorded in quality_appraisal.csv' },
    { item: '12', section: 'Methods', topic: 'Effect measures', status: hasCoded ? 'Reported' : 'Partial', evidenceNote: 'Quantitative & categorical metrics defined in codebook' },
    { item: '13', section: 'Methods', topic: 'Synthesis methods', status: hasCoded ? 'Reported' : 'Partial', evidenceNote: 'Unique paper prevalence + Hare-Hamilton share synthesis' },
    { item: '14', section: 'Methods', topic: 'Reporting bias assessment', status: input.hasValidationRun ? 'Reported' : 'Partial', evidenceNote: 'Inter-rater / inter-model consistency in validation_results.csv' },
    { item: '15', section: 'Methods', topic: 'Certainty assessment', status: input.humanVerifiedCount > 0 ? 'Reported' : 'Partial', evidenceNote: 'HITL provenance authority & quote verification' },
    { item: '16a', section: 'Results', topic: 'Study selection (flow)', status: hasScreening ? 'Reported' : 'Not Reported', evidenceNote: `Identified n=${m.databaseTotalIdentified}, Screened n=${m.stage1Screened}, Included n=${m.totalStudiesIncluded}` },
    { item: '16b', section: 'Results', topic: 'Study selection (excluded)', status: m.fulltextReportsExcluded > 0 ? 'Reported' : 'Partial', evidenceNote: `${m.fulltextReportsExcluded} full-text exclusion(s) in fulltext_exclusions.csv` },
    { item: '17', section: 'Results', topic: 'Study characteristics', status: hasIncluded ? 'Reported' : 'Not Reported', evidenceNote: 'Exported in table1_included_studies.csv / .md' },
    { item: '18', section: 'Results', topic: 'Risk of bias in studies', status: hasIncluded ? 'Reported' : 'Not Reported', evidenceNote: `QA bands: High=${m.qaBandCounts.high}, Moderate=${m.qaBandCounts.moderate}, Low=${m.qaBandCounts.low}` },
    { item: '19', section: 'Results', topic: 'Results of individual studies', status: hasCoded ? 'Reported' : 'Not Reported', evidenceNote: 'coding_wide.csv, coding_long.csv, evidence_quotes.csv' },
    { item: '20', section: 'Results', topic: 'Results of syntheses', status: hasCoded ? 'Reported' : 'Not Reported', evidenceNote: 'Dynamic codebook studio & synthesis tables' },
    { item: '21', section: 'Results', topic: 'Reporting biases', status: input.hasValidationRun ? 'Reported' : 'Partial', evidenceNote: 'Consistency & pilot agreement metrics recorded' },
    { item: '22', section: 'Results', topic: 'Certainty of evidence', status: input.humanVerifiedCount > 0 ? 'Reported' : 'Partial', evidenceNote: 'Verified quote spans & human sign-off' },
    { item: '23', section: 'Discussion', topic: 'Discussion & limitations', status: 'Partial', evidenceNote: 'Author manuscript synthesis section' },
    { item: '24', section: 'Other', topic: 'Registration and protocol', status: input.hasFrozenProtocol ? 'Reported' : 'Partial', evidenceNote: `Frozen protocol v${input.protocolSemver} + amendments log` },
    { item: '25', section: 'Other', topic: 'Support', status: 'Partial', evidenceNote: 'Declared in manuscript funding statement' },
    { item: '26', section: 'Other', topic: 'Competing interests', status: 'Partial', evidenceNote: 'Declared in manuscript disclosures' },
    { item: '27', section: 'Other', topic: 'Availability of data, code, and materials', status: 'Reported', evidenceNote: 'Replication bundle ZIP + CITATION.cff + datapackage.json' },
  ];
}

export function generatePrisma2020ChecklistMarkdown(rows: readonly PrismaChecklistRow[]): string {
  const lines = [
    '# PRISMA 2020 Compliance Matrix',
    '',
    '| Item | Section | Topic | Status | Evidence & Artifact Note |',
    '| :--- | :--- | :--- | :--- | :--- |',
    ...rows.map((r) => `| ${r.item} | ${r.section} | ${r.topic} | ${r.status} | ${r.evidenceNote.replaceAll('|', '\\|')} |`),
  ];
  return `${lines.join('\n')}\n`;
}

export function generatePrisma2020ChecklistCsv(rows: readonly PrismaChecklistRow[]): string {
  const header = 'Item,Section,Topic,Status,Evidence_Note';
  const body = rows.map((r) => [r.item, r.section, r.topic, r.status, r.evidenceNote].map(csvCell).join(','));
  return `${[header, ...body].join('\r\n')}\r\n`;
}
