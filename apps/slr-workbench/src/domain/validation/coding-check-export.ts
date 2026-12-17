import type { Stage4Payload } from '../coding/types';
import { escapeCsv } from '../coding/exports-columns';
import type { CodebookFieldInput, CodingCheckPairInput } from './coding-check';
import { computeCodingCheckReport } from './coding-check';
import { formatItemSubfields } from './coding-check-subfields';
import {
  compareMeasurementField,
  getItemKey,
  getItemListItems,
  getMultiChoiceCodes,
  getSingleChoiceCode,
  round4,
} from './coding-item-comparison';
import { buildDeviceLookup, matchItemListBest } from './coding-item-matcher';

export interface CodingCheckExportPair extends CodingCheckPairInput {
  readonly recordTitle?: string;
  readonly humanCodingId?: string;
  readonly humanCreatedAt?: string;
  readonly aiCodingId?: string;
  readonly aiCreatedAt?: string;
}

function formatMeasurementValue(payload: Stage4Payload, fieldId: string): string {
  const f = payload.fields[fieldId] as Record<string, unknown> | undefined;
  if (!f) return 'NR';
  const isNr = f.status === 'NR' || (Array.isArray(f.codes) && f.codes[0] === 'NR');
  if (isNr) return 'NR';
  const val = String(f.value ?? '').trim();
  const unit = String(f.unit ?? '').trim();
  const single = Boolean(f.single_run);
  return `${val} ${unit} (single_run=${single})`.trim();
}

function pushCsvRow(lines: string[], cols: readonly (string | number)[]): void {
  lines.push(cols.map((c) => escapeCsv(String(c))).join(','));
}

function appendItemListRows(
  lines: string[],
  pair: CodingCheckExportPair,
  field: CodebookFieldInput,
  baseCols: readonly string[]
): void {
  const aiItems = getItemListItems(pair.aiPayload, field.id);
  const humanItems = getItemListItems(pair.humanPayload, field.id);
  if (aiItems.length === 0 && humanItems.length === 0) {
    pushCsvRow(lines, [...baseCols, 0, '(both_empty)', '(none)', '(none)', 'yes', '']);
    return;
  }

  const hDev = buildDeviceLookup(pair.humanPayload);
  const aDev = buildDeviceLookup(pair.aiPayload);
  const matches = matchItemListBest(field.id, humanItems, aiItems, pair.humanPayload, pair.aiPayload);
  let idx = 0;
  for (const m of matches) {
    idx += 1;
    const keyItem = m.humanItem ?? m.aiItem!;
    const k = getItemKey(field.id, keyItem);
    const hStr = formatItemSubfields(field.id, m.humanItem, hDev);
    const aStr = formatItemSubfields(field.id, m.aiItem, aDev);
    const reason = m.agreed ? '' : m.differingSubfields.join('; ');
    pushCsvRow(lines, [...baseCols, idx, k, hStr, aStr, m.agreed ? 'yes' : 'no', reason]);
  }
}

export function generateCodingCheckDetailCsv(
  fields: readonly CodebookFieldInput[],
  pairs: readonly CodingCheckExportPair[]
): string {
  const lines: string[] = [
    [
      'record_id',
      'record_title',
      'human_coding_id',
      'human_created_at',
      'ai_coding_id',
      'ai_created_at',
      'field_id',
      'field_label',
      'section',
      'field_type',
      'item_index',
      'item_key',
      'human_value',
      'ai_value',
      'agree',
      'non_match_reason',
    ].join(','),
  ];

  for (const pair of pairs) {
    for (const field of fields) {
      const label = field.label ?? field.question ?? field.id;
      const baseCols = [
        pair.recordId,
        pair.recordTitle ?? '',
        pair.humanCodingId ?? '',
        pair.humanCreatedAt ?? '',
        pair.aiCodingId ?? '',
        pair.aiCreatedAt ?? '',
        field.id,
        label,
        field.section,
        field.type,
      ];

      if (field.type === 'item_list') {
        appendItemListRows(lines, pair, field, baseCols);
      } else if (field.type === 'multi_choice') {
        const hSet = getMultiChoiceCodes(pair.humanPayload, field.id);
        const aSet = getMultiChoiceCodes(pair.aiPayload, field.id);
        const hSorted = [...hSet].sort();
        const aSorted = [...aSet].sort();
        const onlyH = hSorted.filter((c) => !aSet.has(c));
        const onlyA = aSorted.filter((c) => !hSet.has(c));
        const agreed = onlyH.length === 0 && onlyA.length === 0;
        const reason = agreed
          ? ''
          : `only_human=[${onlyH.join(';')}]; only_ai=[${onlyA.join(';')}]`;
        pushCsvRow(lines, [...baseCols, '', '', hSorted.join('; '), aSorted.join('; '), agreed ? 'yes' : 'no', reason]);
      } else if (field.type === 'measurement') {
        const hVal = formatMeasurementValue(pair.humanPayload, field.id);
        const aVal = formatMeasurementValue(pair.aiPayload, field.id);
        const agreed = compareMeasurementField(pair.aiPayload, pair.humanPayload, field.id);
        pushCsvRow(lines, [...baseCols, '', '', hVal, aVal, agreed ? 'yes' : 'no', agreed ? '' : 'measurement_mismatch']);
      } else {
        const hCode = getSingleChoiceCode(pair.humanPayload, field.id);
        const aCode = getSingleChoiceCode(pair.aiPayload, field.id);
        const agreed = hCode === aCode;
        pushCsvRow(lines, [...baseCols, '', '', hCode, aCode, agreed ? 'yes' : 'no', agreed ? '' : 'code_mismatch']);
      }
    }
  }

  return lines.join('\n') + '\n';
}

function computeFieldPrevalence(
  field: CodebookFieldInput,
  pairs: readonly CodingCheckPairInput[]
): string {
  const n = pairs.length;
  if (field.type === 'multi_choice') {
    const allowed = (field.codes ?? []).map((c) => c.code);
    const total = n * allowed.length;
    if (total === 0) return 'n/a';
    let hCount = 0;
    let aCount = 0;
    for (const p of pairs) {
      const hSet = getMultiChoiceCodes(p.humanPayload, field.id);
      const aSet = getMultiChoiceCodes(p.aiPayload, field.id);
      for (const c of allowed) {
        if (hSet.has(c)) hCount += 1;
        if (aSet.has(c)) aCount += 1;
      }
    }
    return `human=${hCount}/${total} (${((hCount / total) * 100).toFixed(1)}%); ai=${aCount}/${total} (${((aCount / total) * 100).toFixed(1)}%)`;
  }
  if (field.type === 'item_list') {
    let hPapers = 0;
    let aPapers = 0;
    let hItems = 0;
    let aItems = 0;
    for (const p of pairs) {
      const hi = getItemListItems(p.humanPayload, field.id).length;
      const ai = getItemListItems(p.aiPayload, field.id).length;
      if (hi > 0) hPapers += 1;
      if (ai > 0) aPapers += 1;
      hItems += hi;
      aItems += ai;
    }
    return `human_papers=${hPapers}/${n} (${hItems} items); ai_papers=${aPapers}/${n} (${aItems} items)`;
  }
  if (field.type === 'measurement') {
    let hNonNr = 0;
    let aNonNr = 0;
    for (const p of pairs) {
      if (formatMeasurementValue(p.humanPayload, field.id) !== 'NR') hNonNr += 1;
      if (formatMeasurementValue(p.aiPayload, field.id) !== 'NR') aNonNr += 1;
    }
    return `human_non_NR=${hNonNr}/${n}; ai_non_NR=${aNonNr}/${n}`;
  }
  let hNonNr = 0;
  let aNonNr = 0;
  for (const p of pairs) {
    if (getSingleChoiceCode(p.humanPayload, field.id) !== 'NR') hNonNr += 1;
    if (getSingleChoiceCode(p.aiPayload, field.id) !== 'NR') aNonNr += 1;
  }
  return `human_non_NR=${hNonNr}/${n}; ai_non_NR=${aNonNr}/${n}`;
}

function getKappaMethod(fieldType: string, kappa: number | null): string {
  if (fieldType === 'multi_choice') {
    return kappa === null
      ? 'unweighted_cohens_kappa_binary_per_code (n/a: constant)'
      : 'unweighted_cohens_kappa_binary_per_code';
  }
  if (fieldType === 'single_choice') {
    return kappa === null
      ? 'unweighted_cohens_kappa_categorical (n/a: single category)'
      : 'unweighted_cohens_kappa_categorical';
  }
  return 'n/a (not_applicable_for_field_type)';
}

export function generateCodingCheckSummaryCsv(
  fields: readonly CodebookFieldInput[],
  pairs: readonly CodingCheckPairInput[]
): string {
  const report = computeCodingCheckReport(fields, pairs);
  const fieldById = new Map(fields.map((f) => [f.id, f]));
  const lines: string[] = [
    [
      'field_id',
      'field_label',
      'section',
      'field_type',
      'n',
      'papers_agreed',
      'unit_type',
      'agreement_rate',
      'agreement_pct',
      'cohens_kappa',
      'kappa_method',
      'prevalence',
      'corrections_count',
      'strict_papers_agreed',
      'strict_agreement_rate',
      'strict_agreement_pct',
      'strict_corrections_count',
      'status',
    ].join(','),
  ];

  for (const item of report.items) {
    const field = fieldById.get(item.fieldId)!;
    const unitType =
      item.fieldType === 'item_list'
        ? 'per_item'
        : item.fieldType === 'multi_choice'
          ? 'per_code'
          : 'per_paper';
    const prevalence = computeFieldPrevalence(field, pairs);
    const strictAgreed = item.strictAgreedCount ?? item.agreedCount;
    const strictRate = item.strictAgreementRate ?? item.agreementRate;
    const strictCorr = item.strictCorrectionsCount ?? item.correctionsCount;
    pushCsvRow(lines, [
      item.fieldId,
      item.fieldLabel,
      item.section,
      item.fieldType,
      item.doubleCodedCount,
      item.agreedCount,
      unitType,
      round4(item.agreementRate).toFixed(4),
      `${(item.agreementRate * 100).toFixed(1)}%`,
      item.cohensKappa !== null ? item.cohensKappa.toFixed(4) : 'n/a',
      getKappaMethod(item.fieldType, item.cohensKappa),
      prevalence,
      item.correctionsCount,
      strictAgreed,
      round4(strictRate).toFixed(4),
      `${(strictRate * 100).toFixed(1)}%`,
      strictCorr,
      item.status,
    ]);
  }

  return lines.join('\n') + '\n';
}
