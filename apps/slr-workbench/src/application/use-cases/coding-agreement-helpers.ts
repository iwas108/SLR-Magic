import {
  computeCohenKappaCategorical,
  type FieldAgreementReportItem,
  type SingleChoiceKappaResult,
} from '@/domain/coding/agreement';
import { RUNTIME_DIMENSIONS_V2 } from '@/domain/coding/derive';
import type { CodingRecordEntity, Stage4FieldEntry } from '@/domain/coding/types';
import { isStage4FieldItemList, isStage4FieldMeasurement } from '@/domain/coding/types';
import type { CodebookFieldDef } from '@/domain/coding/validate';
import { hasCustomMeasurementSchema } from '@/domain/coding/validate-field-rules';
import { normalizeUnit } from '@/domain/validation/coding-item-comparison';
import { computeWilsonCi95 } from '@/domain/validation/agreement-stats';

export type PairedEntity = { readonly ai: CodingRecordEntity; readonly human: CodingRecordEntity };

export function computePairSetJaccard(
  paired: readonly PairedEntity[],
  extractor: (e: CodingRecordEntity) => Set<string>
): { n: number; meanJaccard: number; percentAgreement: number; wilson: { lower: number; upper: number } } {
  let totalJaccard = 0;
  let exactMatches = 0;
  for (const p of paired) {
    const sA = extractor(p.ai);
    const sB = extractor(p.human);
    const intersection = new Set([...sA].filter((x) => sB.has(x)));
    const union = new Set([...sA, ...sB]);
    const jaccard = union.size === 0 ? 1 : intersection.size / union.size;
    totalJaccard += jaccard;
    if (sA.size === sB.size && intersection.size === sA.size) {
      exactMatches += 1;
    }
  }
  const n = paired.length;
  const meanJaccard = n > 0 ? Math.round((totalJaccard / n) * 10000) / 10000 : 1;
  const pO = n > 0 ? Math.round((exactMatches / n) * 10000) / 10000 : 1;
  return { n, meanJaccard, percentAgreement: pO, wilson: computeWilsonCi95(exactMatches, n) };
}

export function pushKappaItem(
  items: FieldAgreementReportItem[],
  fieldId: string,
  fieldType: string,
  res: SingleChoiceKappaResult,
  agreementMeasure: string
): void {
  items.push({
    fieldId,
    fieldType,
    n: res.n,
    percentAgreement: res.percentAgreement,
    percentAgreementCi95: res.percentAgreementCi95,
    kappa: res.kappa,
    kappaCi95: res.kappaCi95,
    flagLowAgreement: res.kappa < 0.6,
    agreementMeasure,
  });
}

export function pushJaccardItem(
  items: FieldAgreementReportItem[],
  fieldId: string,
  fieldType: string,
  res: { n: number; meanJaccard: number; percentAgreement: number; wilson: { lower: number; upper: number } },
  agreementMeasure: string
): void {
  items.push({
    fieldId,
    fieldType,
    n: res.n,
    percentAgreement: res.percentAgreement,
    percentAgreementCi95: res.wilson,
    kappa: res.meanJaccard,
    meanJaccard: res.meanJaccard,
    flagLowAgreement: res.meanJaccard < 0.6,
    agreementMeasure,
  });
}

export function normalizeNumString(raw: unknown): string {
  const s = String(raw ?? '').replace(/,/g, '').trim();
  const num = Number(s);
  return s.length > 0 && !Number.isNaN(num) ? String(num) : s;
}

export function normalizeScalarAgreementVal(fieldType: 'boolean' | 'numeric' | 'free_text', entry: Stage4FieldEntry | undefined): string {
  if (!entry || isStage4FieldItemList(entry)) return 'NR';
  const rec = entry as { status?: string; value?: unknown; unit?: string };
  if (rec.status === 'NR') return 'NR';
  if (fieldType === 'boolean') {
    if (rec.value === true || rec.value === 'true') return 'TRUE';
    if (rec.value === false || rec.value === 'false') return 'FALSE';
    return 'NR';
  }
  if (fieldType === 'numeric') {
    const n = normalizeNumString(rec.value);
    if (!n) return 'NR';
    const u = normalizeUnit(String(rec.unit ?? ''));
    return u ? `${n}|${u}` : n;
  }
  const txt = typeof rec.value === 'string' ? rec.value.trim().toLowerCase() : String(rec.value ?? '').trim().toLowerCase();
  return txt || 'NR';
}

export function normalizeGenericMeasurementKey(field: CodebookFieldDef, entry: Stage4FieldEntry | undefined): string {
  if (!entry || !isStage4FieldMeasurement(entry)) return 'NR';
  if (entry.status === 'NR') return 'NR';
  if (hasCustomMeasurementSchema(field)) {
    const raw = entry as unknown as Record<string, unknown>;
    const keys = Object.keys(field.item_fields ?? {}).filter((k) => field.item_fields?.[k]?.type !== 'evidence_ref').sort();
    return keys.map((k) => `${k}:${String(raw[k] ?? '').trim().toLowerCase()}`).join('|') || 'NR';
  }
  const v = entry.value === undefined || entry.value === null ? '' : String(entry.value).trim();
  if (!v) return entry.single_run ? 'SINGLE_RUN' : 'NR';
  const u = normalizeUnit(entry.unit ?? '');
  return `${normalizeNumString(v)}|${u}|${entry.single_run ? '1' : '0'}`;
}

export function appendV2DerivedAgreementRows(
  items: FieldAgreementReportItem[],
  paired: readonly PairedEntity[]
): void {
  for (const dim of RUNTIME_DIMENSIONS_V2) {
    const dimPairs = paired.map((p) => ({
      raterA: String(p.ai.derived?.[`status_${dim}`] ?? 'N'),
      raterB: String(p.human.derived?.[`status_${dim}`] ?? 'N'),
    }));
    pushKappaItem(items, `status_${dim}`, 'single_choice', computeCohenKappaCategorical(dimPairs), `Derived R/M/N status kappa (${dim})`);
  }

  const boolOrCatRows: Array<{ id: string; extract: (e: CodingRecordEntity) => string; measure: string }> = [
    { id: 'lowest_edge_twin_tier', extract: (e) => String(e.derived?.lowest_edge_twin_tier ?? 'NR'), measure: "Cohen's kappa on derived lowest_edge_twin_tier" },
    { id: 'off_edge_twin_host', extract: (e) => String(Boolean(e.derived?.off_edge_twin_host)), measure: "Cohen's kappa on derived off_edge_twin_host" },
    { id: 'core_triad_R', extract: (e) => String(Boolean(e.derived?.core_triad_R)), measure: "Cohen's kappa on derived core_triad_R" },
    { id: 'updated_on_edge', extract: (e) => String(e.derived?.updated_on_edge ?? 'NR'), measure: "Cohen's kappa on derived updated_on_edge" },
    { id: 'hil_flag', extract: (e) => String(Boolean(e.derived?.hil_flag)), measure: "Cohen's kappa on derived hil_flag" },
    { id: 'partial_emulation_flag', extract: (e) => String(Boolean(e.derived?.partial_emulation_flag)), measure: "Cohen's kappa on derived partial_emulation_flag" },
    { id: 'agri_label', extract: (e) => String(e.derived?.agri_label ?? 'NR'), measure: "Cohen's kappa on derived agri_label" },
  ];

  for (const row of boolOrCatRows) {
    const pairs = paired.map((p) => ({ raterA: row.extract(p.ai), raterB: row.extract(p.human) }));
    pushKappaItem(items, row.id, 'single_choice', computeCohenKappaCategorical(pairs), row.measure);
  }
}
