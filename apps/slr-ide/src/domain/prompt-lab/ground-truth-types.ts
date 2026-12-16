import { err, ok, type Result } from '@/domain/shared/result';

export type GroundTruthStage = 'STAGE_1' | 'STAGE_2' | 'STAGE_3' | 'STAGE_4';

export type GroundTruthSource =
  | 'MANUAL'
  | 'CSV_IMPORT'
  | 'JSON_IMPORT'
  | 'TRACK_A_CONSENSUS'
  | 'TRACK_B_CALIBRATION'
  | 'HUMAN_REVIEW_SYNC';

export type GroundTruthBinaryLabel = 'INCLUDE' | 'EXCLUDE';

export interface GroundTruthItem {
  readonly id: string;
  readonly recordId?: string | null;
  readonly title: string;
  readonly abstract: string;
  readonly year?: number | null;
  readonly authors?: string;
  readonly fullTextExcerpt?: string;
  readonly expectedDecision: GroundTruthBinaryLabel;
  readonly expectedExclusionCodes?: readonly string[];
  readonly expectedQaScore?: number | null;
  readonly expectedFields?: Readonly<Record<string, unknown>>;
  readonly rationale?: string;
  readonly reviewerSource?: string;
}

export interface GroundTruthDataset {
  readonly id: string;
  readonly projectId: string;
  readonly name: string;
  readonly description: string;
  readonly stage: GroundTruthStage;
  readonly source: GroundTruthSource;
  readonly items: readonly GroundTruthItem[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

const VALID_STAGES = new Set<GroundTruthStage>(['STAGE_1', 'STAGE_2', 'STAGE_3', 'STAGE_4']);
const VALID_SOURCES = new Set<GroundTruthSource>([
  'MANUAL', 'CSV_IMPORT', 'JSON_IMPORT',
  'TRACK_A_CONSENSUS', 'TRACK_B_CALIBRATION', 'HUMAN_REVIEW_SYNC',
]);

export function stageNumberFromGroundTruthStage(stage: GroundTruthStage): number {
  switch (stage) {
    case 'STAGE_1': return 1;
    case 'STAGE_2': return 2;
    case 'STAGE_3': return 3;
    case 'STAGE_4': return 4;
  }
}

export function formatGroundTruthStageLabel(stage: GroundTruthStage): string {
  switch (stage) {
    case 'STAGE_1': return 'Stage 1 — Title & Abstract';
    case 'STAGE_2': return 'Stage 2 — Full-Text Eligibility';
    case 'STAGE_3': return 'Stage 3 — Quality Appraisal';
    case 'STAGE_4': return 'Stage 4 — Data Extraction';
  }
}

export function formatGroundTruthSourceLabel(source: GroundTruthSource): string {
  switch (source) {
    case 'MANUAL': return 'Manual curation';
    case 'CSV_IMPORT': return 'CSV import';
    case 'JSON_IMPORT': return 'JSON import';
    case 'TRACK_A_CONSENSUS': return 'Track A human consensus';
    case 'TRACK_B_CALIBRATION': return 'Track B blind calibration';
    case 'HUMAN_REVIEW_SYNC': return 'Verified human decisions';
  }
}

export function normalizeBinaryDecisionLabel(raw: unknown): GroundTruthBinaryLabel | null {
  if (typeof raw === 'boolean') return raw ? 'INCLUDE' : 'EXCLUDE';
  if (typeof raw === 'number') {
    if (raw === 1) return 'INCLUDE';
    if (raw === 0) return 'EXCLUDE';
    return null;
  }
  if (typeof raw !== 'string') return null;
  const norm = raw.trim().toUpperCase();
  if (norm === 'INCLUDE' || norm === 'INCLUDED' || norm === 'INC' || norm === 'YES' || norm === 'TRUE' || norm === '1' || norm === 'ACCEPT' || norm === 'ACCEPTED') {
    return 'INCLUDE';
  }
  if (norm === 'EXCLUDE' || norm === 'EXCLUDED' || norm === 'EXC' || norm === 'NO' || norm === 'FALSE' || norm === '0' || norm === 'REJECT' || norm === 'REJECTED') {
    return 'EXCLUDE';
  }
  return null;
}

export function validateGroundTruthItem(raw: unknown, fallbackId: string): Result<GroundTruthItem> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return err('VALIDATION_ERROR', 'Ground-truth item must be an object.');
  }
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : fallbackId;
  const title = typeof obj.title === 'string' ? obj.title.trim() : '';
  if (!title) return err('VALIDATION_ERROR', `Ground-truth item ${id} requires a non-empty title.`);
  const expectedDecision = normalizeBinaryDecisionLabel(obj.expectedDecision ?? obj.decision ?? obj.label);
  if (!expectedDecision) {
    return err('VALIDATION_ERROR', `Ground-truth item "${title}" has invalid expected decision.`);
  }
  const abstract = typeof obj.abstract === 'string' ? obj.abstract.trim() : '';
  const year = typeof obj.year === 'number' && Number.isFinite(obj.year) ? Math.trunc(obj.year) : null;
  const authors = typeof obj.authors === 'string' && obj.authors.trim() ? obj.authors.trim() : undefined;
  const fullTextExcerpt = typeof obj.fullTextExcerpt === 'string' && obj.fullTextExcerpt.trim() ? obj.fullTextExcerpt.trim() : undefined;
  const expectedExclusionCodes = Array.isArray(obj.expectedExclusionCodes)
    ? obj.expectedExclusionCodes.filter((c): c is string => typeof c === 'string' && c.trim().length > 0).map((c) => c.trim())
    : undefined;
  const expectedQaScore = typeof obj.expectedQaScore === 'number' && Number.isFinite(obj.expectedQaScore) ? obj.expectedQaScore : null;
  const rationale = typeof obj.rationale === 'string' && obj.rationale.trim() ? obj.rationale.trim() : undefined;
  const reviewerSource = typeof obj.reviewerSource === 'string' && obj.reviewerSource.trim() ? obj.reviewerSource.trim() : undefined;
  const recordId = typeof obj.recordId === 'string' && obj.recordId.trim() ? obj.recordId.trim() : null;
  const expectedFields = obj.expectedFields && typeof obj.expectedFields === 'object' && !Array.isArray(obj.expectedFields)
    ? (obj.expectedFields as Readonly<Record<string, unknown>>)
    : undefined;

  return ok({
    id, recordId, title, abstract, year, authors, fullTextExcerpt,
    expectedDecision, expectedExclusionCodes, expectedQaScore, expectedFields, rationale, reviewerSource,
  });
}

export function validateGroundTruthDataset(
  raw: unknown,
  projectId: string,
  fallbackId: string,
  nowIso: string
): Result<GroundTruthDataset> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return err('VALIDATION_ERROR', 'Ground-truth dataset must be an object.');
  }
  const obj = raw as Record<string, unknown>;
  const dsProjectId = typeof obj.projectId === 'string' && obj.projectId.trim() ? obj.projectId.trim() : projectId;
  if (dsProjectId !== projectId) {
    return err('VALIDATION_ERROR', 'Ground-truth dataset projectId mismatch.');
  }
  const name = typeof obj.name === 'string' ? obj.name.trim() : '';
  if (!name) return err('VALIDATION_ERROR', 'Ground-truth dataset name is required.');
  const stage = typeof obj.stage === 'string' && VALID_STAGES.has(obj.stage as GroundTruthStage)
    ? (obj.stage as GroundTruthStage)
    : null;
  if (!stage) return err('VALIDATION_ERROR', 'Invalid ground-truth dataset stage.');
  const source = typeof obj.source === 'string' && VALID_SOURCES.has(obj.source as GroundTruthSource)
    ? (obj.source as GroundTruthSource)
    : 'MANUAL';
  const rawItems = Array.isArray(obj.items) ? obj.items : [];
  const items: GroundTruthItem[] = [];
  for (let i = 0; i < rawItems.length; i++) {
    const itemRes = validateGroundTruthItem(rawItems[i], `gt-${i + 1}`);
    if (!itemRes.ok) return itemRes;
    items.push(itemRes.value);
  }
  const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : fallbackId;
  return ok({
    id,
    projectId,
    name,
    description: typeof obj.description === 'string' ? obj.description.trim() : '',
    stage,
    source,
    items,
    createdAt: typeof obj.createdAt === 'string' && obj.createdAt ? obj.createdAt : nowIso,
    updatedAt: typeof obj.updatedAt === 'string' && obj.updatedAt ? obj.updatedAt : nowIso,
  });
}

function parseCsvRows(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < csvText.length; i++) {
    const ch = csvText[i]!;
    if (inQuotes) {
      if (ch === '"' && csvText[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && csvText[i + 1] === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim().length > 0));
}

export function parseGroundTruthCsv(csvText: string): Result<GroundTruthItem[]> {
  const rows = parseCsvRows(csvText.trim());
  if (rows.length < 2) {
    return err('VALIDATION_ERROR', 'CSV must include a header row and at least one data row.');
  }
  const headers = rows[0]!.map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'));
  const col = (...names: string[]): number => headers.findIndex((h) => names.includes(h));
  const titleIdx = col('title', 'paper_title');
  const decisionIdx = col('expected_decision', 'expecteddecision', 'decision', 'label', 'ground_truth');
  if (titleIdx < 0 || decisionIdx < 0) {
    return err('VALIDATION_ERROR', 'CSV must include "title" and "expected_decision" (or "decision"/"label") columns.');
  }
  const idIdx = col('id', 'item_id');
  const recordIdIdx = col('record_id', 'paper_id');
  const abstractIdx = col('abstract');
  const yearIdx = col('year');
  const authorsIdx = col('authors');
  const fullTextIdx = col('full_text', 'fulltext', 'full_text_excerpt');
  const codesIdx = col('exclusion_codes', 'expected_exclusion_codes', 'codes');
  const rationaleIdx = col('rationale', 'notes', 'reason');
  const qaIdx = col('qa_score', 'expected_qa_score');

  const items: GroundTruthItem[] = [];
  for (let r = 1; r < rows.length; r++) {
    const cells = rows[r]!;
    const title = (cells[titleIdx] ?? '').trim();
    const rawDecision = (cells[decisionIdx] ?? '').trim();
    const expectedDecision = normalizeBinaryDecisionLabel(rawDecision);
    if (!title) return err('VALIDATION_ERROR', `CSV row ${r + 1} is missing a title.`);
    if (!expectedDecision) return err('VALIDATION_ERROR', `CSV row ${r + 1} has invalid decision "${rawDecision}".`);
    const yearRaw = yearIdx >= 0 ? Number.parseInt((cells[yearIdx] ?? '').trim(), 10) : NaN;
    const qaRaw = qaIdx >= 0 ? Number.parseFloat((cells[qaIdx] ?? '').trim()) : NaN;
    const rawCodes = codesIdx >= 0 ? (cells[codesIdx] ?? '').trim() : '';
    items.push({
      id: idIdx >= 0 && (cells[idIdx] ?? '').trim() ? (cells[idIdx] ?? '').trim() : `csv-${r}`,
      recordId: recordIdIdx >= 0 && (cells[recordIdIdx] ?? '').trim() ? (cells[recordIdIdx] ?? '').trim() : null,
      title,
      abstract: abstractIdx >= 0 ? (cells[abstractIdx] ?? '').trim() : '',
      year: Number.isFinite(yearRaw) ? yearRaw : null,
      authors: authorsIdx >= 0 && (cells[authorsIdx] ?? '').trim() ? (cells[authorsIdx] ?? '').trim() : undefined,
      fullTextExcerpt: fullTextIdx >= 0 && (cells[fullTextIdx] ?? '').trim() ? (cells[fullTextIdx] ?? '').trim() : undefined,
      expectedDecision,
      expectedExclusionCodes: rawCodes ? rawCodes.split(/[;|]/).map((s) => s.trim()).filter(Boolean) : undefined,
      expectedQaScore: Number.isFinite(qaRaw) ? qaRaw : null,
      rationale: rationaleIdx >= 0 && (cells[rationaleIdx] ?? '').trim() ? (cells[rationaleIdx] ?? '').trim() : undefined,
    });
  }
  return ok(items);
}
