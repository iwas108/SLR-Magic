import {
  buildHardwareMap,
  evaluateRuntimeItemV1Rmn,
  evaluateRuntimeItemV2Rmn,
  parseCodebookMajorVersion,
} from './derive';
import {
  escapeCsv,
  formatItemSubfieldCsv,
} from './exports-columns';
import type {
  CodingDerivedVariables,
  Stage4EvidenceItem,
  Stage4FieldItemList,
  Stage4FieldMeasurement,
  Stage4FieldSingleChoice,
  Stage4Payload,
} from './types';

export interface CodingExportPaperRecord {
  readonly recordId: string;
  readonly bibtexKey: string;
  readonly companionRecordIds?: readonly string[];
  readonly companionDois?: readonly string[];
  readonly coderType: string;
  readonly codebookVersion: string;
  readonly payload: Stage4Payload;
  readonly derived: CodingDerivedVariables;
}

export interface LongRowContext {
  readonly rec: CodingExportPaperRecord;
  readonly evidenceList: readonly Stage4EvidenceItem[];
  readonly compIds: string;
  readonly compDois: string;
  readonly efVal: string;
  readonly emfVal: string;
  readonly uoeVal: string;
  readonly extraCols: readonly string[];
  readonly hwMap: ReturnType<typeof buildHardwareMap>;
  readonly major: number;
  readonly codeLabels: ReadonlyMap<string, string>;
  readonly codebookFieldTypes?: ReadonlyMap<string, string>;
}

const VERIFIED_PRIORITY = ['FUZZY', 'ELLIPSIS', 'TABLE_CELLS', 'NORMALISED'] as const;

export function findEvidenceDetails(
  eids: readonly string[],
  evidenceList: readonly Stage4EvidenceItem[]
): {
  readonly quotes: string;
  readonly locations: string;
  readonly verified: string;
} {
  const matching = evidenceList.filter((e) => eids.includes(e.id));
  const quotes = matching.map((e) => e.quote).join(' || ');
  const locations = matching.map((e) => e.location).join('; ');
  if (matching.length === 0) return { quotes, locations, verified: 'UNVERIFIED' };
  if (matching.some((e) => !e.quote_verified || e.quote_verified === 'UNVERIFIED')) {
    return { quotes, locations, verified: 'UNVERIFIED' };
  }
  if (matching.some((e) => e.quote_verified === 'CHECK_IN_PDF_VISUAL')) {
    return { quotes, locations, verified: 'CHECK_IN_PDF_VISUAL' };
  }
  if (matching.every((e) => e.quote_verified === 'EXACT')) {
    return { quotes, locations, verified: 'EXACT' };
  }
  if (matching.every((e) => e.quote_verified === 'NOT_REQUIRED')) {
    return { quotes, locations, verified: 'NOT_REQUIRED' };
  }
  const matchedStatus = VERIFIED_PRIORITY.find((st) => matching.some((e) => e.quote_verified === st));
  return { quotes, locations, verified: matchedStatus ?? 'EXACT' };
}

export function formatCsvDerivedVal(val: unknown): string {
  if (Array.isArray(val)) return escapeCsv(val.join('; '));
  if (val === true) return '1';
  if (val === false) return '0';
  return escapeCsv(String(val ?? ''));
}

export function resolveRecordCodebookMajor(
  recordVersion: string | undefined,
  codebookVersion: string | undefined
): number {
  for (const v of [recordVersion, codebookVersion]) {
    try {
      return parseCodebookMajorVersion(v);
    } catch {
      /* try next version string */
    }
  }
  return 2;
}

export function appendItemListLongRows(
  ctx: LongRowContext,
  fieldId: string,
  entry: Stage4FieldItemList,
  rows: string[]
): void {
  const { rec, evidenceList, compIds, compDois, efVal, emfVal, uoeVal, extraCols, hwMap, major } = ctx;
  const emptyExtras = extraCols.map(() => '');
  if (entry.items.length === 0) {
    rows.push([
      escapeCsv(rec.recordId), escapeCsv(rec.bibtexKey), escapeCsv(fieldId), 0, '',
      escapeCsv(entry.status), escapeCsv(entry.status === 'NR' ? 'Not reported' : ''), '', '', '',
      '', '', '', 'NOT_REQUIRED', escapeCsv(rec.coderType), escapeCsv(rec.codebookVersion),
      escapeCsv(compIds), escapeCsv(compDois), '', '', efVal, emfVal, uoeVal, '', '',
      ...emptyExtras,
    ].join(','));
    return;
  }

  entry.items.forEach((item, idx) => {
    const eids = item.evidence_ids ?? [];
    const details = findEvidenceDetails(eids, evidenceList);
    const subfield = String(item.dimension ?? item.role ?? item.kind ?? '');
    const codeVal = String(
      item.tier ?? item.family ?? item.metric_type ?? item.metric_verbatim ?? item.name_verbatim ?? item.resource ?? ''
    );
    const rmnEval =
      fieldId === 'runtime_measurements' && entry.status === 'CODED'
        ? (major === 2 ? evaluateRuntimeItemV2Rmn(item, hwMap) : evaluateRuntimeItemV1Rmn(item))
        : null;
    const extraVals = extraCols.map((col) => {
      if (col === 'rmn_item') return rmnEval ? escapeCsv(rmnEval.rmn) : '';
      if (col === 'rmn_item_reason') return rmnEval ? escapeCsv(rmnEval.reasons.join('; ')) : '';
      return formatItemSubfieldCsv(item[col]);
    });
    rows.push([
      escapeCsv(rec.recordId), escapeCsv(rec.bibtexKey), escapeCsv(fieldId), idx + 1,
      escapeCsv(subfield), escapeCsv(codeVal), '', '', escapeCsv(item.value ?? ''), escapeCsv(item.unit ?? ''),
      escapeCsv(eids.join('; ')), escapeCsv(details.quotes), escapeCsv(details.locations),
      escapeCsv(details.verified), escapeCsv(rec.coderType), escapeCsv(rec.codebookVersion),
      escapeCsv(compIds), escapeCsv(compDois), escapeCsv(String(item.function ?? '')),
      escapeCsv(String(item.model_update ?? '')), efVal, emfVal, uoeVal,
      escapeCsv(String(item.accuracy_reporting ?? '')), escapeCsv(String(item.accuracy_metric_verbatim ?? '')),
      ...extraVals,
    ].join(','));
  });
}

export function appendMeasurementLongRow(
  ctx: LongRowContext,
  fieldId: string,
  entry: Stage4FieldMeasurement,
  rows: string[]
): void {
  const { rec, evidenceList, compIds, compDois, efVal, emfVal, uoeVal, extraCols, codebookFieldTypes } = ctx;
  const val = entry.value === undefined || entry.value === null ? '' : String(entry.value);
  const unit = entry.unit ?? '';
  const status = entry.status ?? (val.trim() ? 'CODED' : 'NR');
  const eids = entry.evidence_ids ?? [];
  const details =
    eids.length > 0
      ? findEvidenceDetails(eids, evidenceList)
      : { quotes: '', locations: '', verified: status === 'NR' ? 'NOT_REQUIRED' : 'UNVERIFIED' };
  const fType = codebookFieldTypes?.get(fieldId);
  const label =
    status === 'NR'
      ? 'Not reported'
      : entry.single_run
        ? 'Single run'
        : fType === 'boolean'
          ? 'Boolean'
          : fType === 'numeric'
            ? 'Numeric'
            : fType === 'free_text'
              ? 'Free text'
              : 'Coded measurement';
  const recObj = entry as unknown as Record<string, unknown>;
  const extraVals = extraCols.map((col) =>
    col === 'rmn_item' || col === 'rmn_item_reason' ? '' : formatItemSubfieldCsv(recObj[col])
  );
  rows.push([
    escapeCsv(rec.recordId), escapeCsv(rec.bibtexKey), escapeCsv(fieldId), 0, '',
    escapeCsv(status), escapeCsv(label), escapeCsv(entry.other_text ?? ''), escapeCsv(val), escapeCsv(unit),
    escapeCsv(eids.join('; ')), escapeCsv(details.quotes), escapeCsv(details.locations),
    escapeCsv(details.verified), escapeCsv(rec.coderType), escapeCsv(rec.codebookVersion),
    escapeCsv(compIds), escapeCsv(compDois), '', '', efVal, emfVal, uoeVal, '', '',
    ...extraVals,
  ].join(','));
}

export function appendChoiceLongRows(
  ctx: LongRowContext,
  fieldId: string,
  entry: Stage4FieldSingleChoice,
  rows: string[]
): void {
  const { rec, evidenceList, compIds, compDois, efVal, emfVal, uoeVal, extraCols, codeLabels } = ctx;
  const emptyExtras = extraCols.map(() => '');
  const codes = entry.codes ?? [];
  for (const code of codes) {
    const eids = entry.evidence_ids ?? [];
    const details = findEvidenceDetails(eids, evidenceList);
    const label = codeLabels.get(`${fieldId}:${code}`) ?? code;
    rows.push([
      escapeCsv(rec.recordId), escapeCsv(rec.bibtexKey), escapeCsv(fieldId), 0, '',
      escapeCsv(code), escapeCsv(label), escapeCsv(entry.other_text ?? ''), '', '',
      escapeCsv(eids.join('; ')), escapeCsv(details.quotes), escapeCsv(details.locations),
      escapeCsv(details.verified), escapeCsv(rec.coderType), escapeCsv(rec.codebookVersion),
      escapeCsv(compIds), escapeCsv(compDois), '', '', efVal, emfVal, uoeVal, '', '',
      ...emptyExtras,
    ].join(','));
  }
}
