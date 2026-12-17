import {
  isStage4FieldItemList,
  isStage4FieldMeasurement,
} from './types';
import {
  buildHardwareMap,
  parseCodebookMajorVersion,
} from './derive';
import { isEdgeDtCodebook } from './generic-consistency-dsl';
import type { CodebookDef } from './validate';
import {
  CODING_LONG_BASE_HEADERS,
  escapeCsv,
  formatWideMeasurementVals,
  getWideCsvDerivedCols,
  getWideCsvDerivedVals,
  getWideMeasurementCols,
  resolveCodingLongExtraColumns,
  resolveMeasurementFields,
  stringifyScalarValue,
} from './exports-columns';
import {
  appendChoiceLongRows,
  appendItemListLongRows,
  appendMeasurementLongRow,
  formatCsvDerivedVal,
  resolveRecordCodebookMajor,
  type CodingExportPaperRecord,
  type LongRowContext,
} from './exports-long-helpers';

export type { CodingExportPaperRecord };

export function generateCodingLongCsv(
  records: readonly CodingExportPaperRecord[],
  codebook: CodebookDef
): string {
  const codeLabels = new Map<string, string>();
  const codebookFieldTypes = new Map<string, string>();
  for (const field of codebook.fields) {
    codebookFieldTypes.set(field.id, field.type);
    for (const c of field.codes ?? []) {
      codeLabels.set(`${field.id}:${c.code}`, c.label ?? c.code);
    }
  }

  const extraCols = resolveCodingLongExtraColumns(codebook);
  const headers = [...CODING_LONG_BASE_HEADERS, ...extraCols];
  const rows: string[] = [headers.join(',')];

  for (const rec of records) {
    const fields = rec.payload.fields ?? {};
    const hwField = fields['hardware_units'];
    const hwItems =
      hwField && isStage4FieldItemList(hwField) && hwField.status === 'CODED' ? hwField.items : [];
    const ctx: LongRowContext = {
      rec,
      evidenceList: rec.payload.evidence ?? [],
      compIds: (rec.companionRecordIds ?? []).join('; '),
      compDois: (rec.companionDois ?? []).join('; '),
      efVal: formatCsvDerivedVal(rec.derived?.edge_functions),
      emfVal: formatCsvDerivedVal(rec.derived?.edge_model_families),
      uoeVal: formatCsvDerivedVal(rec.derived?.updated_on_edge),
      extraCols,
      hwMap: buildHardwareMap(hwItems),
      major: resolveRecordCodebookMajor(rec.codebookVersion, codebook.version),
      codeLabels,
      codebookFieldTypes,
    };

    for (const [fieldId, entry] of Object.entries(fields)) {
      if (isStage4FieldItemList(entry)) {
        appendItemListLongRows(ctx, fieldId, entry, rows);
      } else if (isStage4FieldMeasurement(entry)) {
        appendMeasurementLongRow(ctx, fieldId, entry, rows);
      } else {
        appendChoiceLongRows(ctx, fieldId, entry, rows);
      }
    }
  }

  return rows.join('\n');
}

export function generateCodingWideCsv(
  records: readonly CodingExportPaperRecord[],
  codebook: CodebookDef
): string {
  const singleChoiceFields: string[] = [];
  const multiChoiceCols: Array<{ fieldId: string; code: string; colName: string }> = [];
  const scalarFields: Array<{ id: string; type: 'boolean' | 'numeric' | 'free_text' }> = [];

  for (const field of codebook.fields) {
    if (field.type === 'single_choice') {
      singleChoiceFields.push(field.id);
    } else if (field.type === 'multi_choice') {
      for (const c of field.codes ?? []) {
        multiChoiceCols.push({
          fieldId: field.id,
          code: c.code,
          colName: `${field.id}__${c.code}`,
        });
      }
    } else if (field.type === 'boolean' || field.type === 'numeric' || field.type === 'free_text') {
      scalarFields.push({ id: field.id, type: field.type });
    }
  }
  const scalarCols = scalarFields.flatMap((f) => (f.type === 'numeric' ? [f.id, `${f.id}_unit`] : [f.id]));

  const isEdgeDt = isEdgeDtCodebook(codebook);
  const versionToUse = codebook.version ?? records[0]?.codebookVersion;
  const isV2 = isEdgeDt && parseCodebookMajorVersion(versionToUse) === 2;
  const derivedCols = isEdgeDt ? getWideCsvDerivedCols(isV2) : [];
  const v2ExtraCols = isV2
    ? [
        'function',
        'model_update',
        'edge_functions',
        'edge_model_families',
        'updated_on_edge',
        'accuracy_on_edge_level',
        'accuracy_off_target_after_optimisation',
      ]
    : [];
  const measurementFields = resolveMeasurementFields(codebook);
  const measurementCols = getWideMeasurementCols(measurementFields);

  const headers = [
    'paper_id',
    'bibtex_key',
    'coder_type',
    'codebook_version',
    'companion_record_ids',
    'companion_dois',
    ...singleChoiceFields,
    ...multiChoiceCols.map((c) => c.colName),
    ...derivedCols,
    ...v2ExtraCols,
    ...measurementCols,
    ...scalarCols,
  ];

  const rows: string[] = [headers.join(',')];

  for (const rec of records) {
    const compIds = (rec.companionRecordIds ?? []).join('; ');
    const compDois = (rec.companionDois ?? []).join('; ');
    const fields = rec.payload.fields ?? {};
    const singleVals = singleChoiceFields.map((fid) => {
      const entry = fields[fid];
      if (!entry || isStage4FieldItemList(entry)) return '';
      return escapeCsv(entry.codes?.[0] ?? '');
    });

    const multiVals = multiChoiceCols.map((col) => {
      const entry = fields[col.fieldId];
      if (!entry || isStage4FieldItemList(entry)) return '0';
      return (entry.codes ?? []).includes(col.code) ? '1' : '0';
    });

    const derivedVals = isEdgeDt ? getWideCsvDerivedVals(rec.derived, isV2) : [];
    const v2ExtraVals = isV2
      ? [
          formatCsvDerivedVal(rec.derived?.function),
          formatCsvDerivedVal(rec.derived?.model_update),
          formatCsvDerivedVal(rec.derived?.edge_functions),
          formatCsvDerivedVal(rec.derived?.edge_model_families),
          formatCsvDerivedVal(rec.derived?.updated_on_edge),
          formatCsvDerivedVal(rec.derived?.accuracy_on_edge_level),
          formatCsvDerivedVal(rec.derived?.accuracy_off_target_after_optimisation),
        ]
      : [];
    const measurementVals = measurementFields.flatMap((fid) =>
      formatWideMeasurementVals(fields[fid], rec.payload.evidence ?? [])
    );
    const scalarVals = scalarFields.flatMap((sf) => {
      const entry = fields[sf.id];
      if (!entry || isStage4FieldItemList(entry)) return sf.type === 'numeric' ? ['', ''] : [''];
      const recEntry = entry as { status?: string; value?: unknown; unit?: string };
      const valStr = recEntry.status === 'NR' ? 'NR' : stringifyScalarValue(recEntry.value);
      return sf.type === 'numeric'
        ? [escapeCsv(valStr), escapeCsv(recEntry.status === 'NR' ? '' : (recEntry.unit ?? ''))]
        : [escapeCsv(valStr)];
    });

    rows.push(
      [
        escapeCsv(rec.recordId),
        escapeCsv(rec.bibtexKey),
        escapeCsv(rec.coderType),
        escapeCsv(rec.codebookVersion),
        escapeCsv(compIds),
        escapeCsv(compDois),
        ...singleVals,
        ...multiVals,
        ...derivedVals,
        ...v2ExtraVals,
        ...measurementVals,
        ...scalarVals,
      ].join(',')
    );
  }

  return rows.join('\n');
}

export function generateEvidenceSupplementCsv(
  records: readonly CodingExportPaperRecord[]
): string {
  const headers = ['paper_id', 'bibtex_key', 'field_id', 'code', 'quote', 'location', 'quote_verified'];
  const rows: string[] = [headers.join(',')];

  for (const rec of records) {
    const evidenceList = rec.payload.evidence ?? [];
    const evidenceById = new Map(evidenceList.map((e) => [e.id, e]));
    for (const [fieldId, entry] of Object.entries(rec.payload.fields ?? {})) {
      if (isStage4FieldItemList(entry)) {
        entry.items.forEach((item, idx) => {
          const itemLabel = String(
            item.metric_verbatim ?? item.name_verbatim ?? item.model_verbatim ?? item.dimension ?? item.resource ?? item.tier ?? `item_${idx + 1}`
          );
          for (const eid of item.evidence_ids ?? []) {
            const ev = evidenceById.get(eid);
            if (ev) {
              rows.push([
                escapeCsv(rec.recordId), escapeCsv(rec.bibtexKey), escapeCsv(fieldId),
                escapeCsv(itemLabel), escapeCsv(ev.quote), escapeCsv(ev.location),
                escapeCsv(ev.quote_verified ?? 'UNVERIFIED'),
              ].join(','));
            }
          }
        });
        continue;
      }
      if (isStage4FieldMeasurement(entry)) {
        const val = stringifyScalarValue(entry.value);
        const unit = entry.unit ?? '';
        const status = entry.status ?? (val.trim() ? 'CODED' : 'NR');
        const codeSummary = val.trim() ? [val.trim(), unit.trim()].filter(Boolean).join(' ') : status;
        for (const eid of entry.evidence_ids ?? []) {
          const ev = evidenceById.get(eid);
          if (ev) {
            rows.push([
              escapeCsv(rec.recordId), escapeCsv(rec.bibtexKey), escapeCsv(fieldId),
              escapeCsv(codeSummary), escapeCsv(ev.quote), escapeCsv(ev.location),
              escapeCsv(ev.quote_verified ?? 'UNVERIFIED'),
            ].join(','));
          }
        }
        continue;
      }
      for (const code of entry.codes ?? []) {
        for (const eid of entry.evidence_ids ?? []) {
          const ev = evidenceById.get(eid);
          if (ev) {
            rows.push(
              [
                escapeCsv(rec.recordId),
                escapeCsv(rec.bibtexKey),
                escapeCsv(fieldId),
                escapeCsv(code),
                escapeCsv(ev.quote),
                escapeCsv(ev.location),
                escapeCsv(ev.quote_verified ?? 'UNVERIFIED'),
              ].join(',')
            );
          }
        }
      }
    }
  }

  return rows.join('\n');
}
