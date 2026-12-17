import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  deriveCodingVariables,
  RUNTIME_DIMENSIONS_V2,
  V2_METRIC_TYPES,
} from '../coding/derive';
import {
  generateCodingLongCsv,
  generateCodingWideCsv,
  generateEvidenceSupplementCsv,
  type CodingExportPaperRecord,
} from '../coding/exports';
import { extractSchemaItemAndMeasurementSubfields } from '../coding/exports-columns';
import type { Stage4Payload } from '../coding/types';
import type { CodebookDef } from '../coding/validate';
import { generateStage4ResponseSchema } from '../protocol/codebook-renderer';
import type { Codebook } from '../protocol/codebook-types';

function parseCsvRows(csv: string): Array<Record<string, string>> {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < csv.length; i++) {
    const ch = csv[i]!;
    if (ch === '"') {
      if (inQuotes && csv[i + 1] === '"') {
        cell += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (!inQuotes && ch === ',') {
      currentRow.push(cell);
      cell = '';
      continue;
    }
    if (!inQuotes && (ch === '\n' || ch === '\r')) {
      if (ch === '\r' && csv[i + 1] === '\n') i++;
      currentRow.push(cell);
      if (currentRow.some((c) => c.length > 0)) rows.push(currentRow);
      currentRow = [];
      cell = '';
      continue;
    }
    cell += ch;
  }
  currentRow.push(cell);
  if (currentRow.some((c) => c.length > 0)) rows.push(currentRow);
  if (rows.length === 0) return [];
  const headers = rows[0]!;
  return rows.slice(1).map((cells) => {
    const row: Record<string, string> = {};
    headers.forEach((h, idx) => {
      row[h] = cells[idx] ?? '';
    });
    return row;
  });
}

function resolveRepoRoot(): string {
  const cwd = process.cwd();
  return fs.existsSync(path.join(cwd, 'docs')) ? cwd : path.resolve(cwd, '..');
}

describe('M5.54 Complete Item-Level Stage 4 Exports & RMN Item Derivation', () => {
  const repoRoot = resolveRepoRoot();
  const codebook230 = JSON.parse(
    fs.readFileSync(path.join(repoRoot, 'docs/test_candidates/codebook_v2_3_0_test.json'), 'utf8')
  ) as Codebook & CodebookDef;
  const schema230 = generateStage4ResponseSchema(codebook230) as unknown as Record<string, unknown>;
  const schemaV1 = JSON.parse(
    fs.readFileSync(path.join(repoRoot, 'docs/prompts_v2/stage4_schema.json'), 'utf8')
  ) as Record<string, unknown>;
  const pvInverterPayload = JSON.parse(
    fs.readFileSync(
      path.join(repoRoot, 'src/application/__tests__/fixtures/stage4-import-pv-inverter.json'),
      'utf8'
    )
  ) as Stage4Payload;

  it('exports every schema subfield for all item_list and measurement fields (v2.3.0 & v1) without dropping any', () => {
    const longCsv230 = generateCodingLongCsv([], codebook230);
    const headers230 = new Set(longCsv230.split('\n')[0]!.split(','));

    const subfields230 = extractSchemaItemAndMeasurementSubfields(schema230);
    for (const [fieldId, subfields] of Object.entries(subfields230)) {
      for (const sf of subfields) {
        expect(headers230.has(sf), `v2.3.0 ${fieldId}.${sf} missing from coding_long.csv`).toBe(true);
      }
    }

    const subfieldsV1 = extractSchemaItemAndMeasurementSubfields(schemaV1);
    for (const [fieldId, subfields] of Object.entries(subfieldsV1)) {
      for (const sf of subfields) {
        expect(headers230.has(sf), `v1 ${fieldId}.${sf} missing from coding_long.csv`).toBe(true);
      }
    }

    // Dynamic fallback when a codebook adds a novel subfield
    const customCodebook: CodebookDef = {
      version: '2.3.0',
      fields: [
        ...codebook230.fields,
        {
          id: 'custom_items',
          type: 'item_list',
          item_fields: { custom_tag: { type: 'text' }, evidence_ids: { type: 'evidence_ref' } },
        },
      ],
    };
    const customCsv = generateCodingLongCsv(
      [
        {
          recordId: 'r-dyn',
          bibtexKey: 'dyn2026',
          coderType: 'AI',
          codebookVersion: '2.3.0',
          payload: {
            evidence: [],
            fields: {
              custom_items: { status: 'CODED', items: [{ custom_tag: 'alpha', evidence_ids: [] }] },
            },
          },
          derived: deriveCodingVariables({ evidence: [], fields: {} }, customCodebook),
        },
      ],
      customCodebook
    );
    const dynRows = parseCsvRows(customCsv);
    expect(dynRows[0]?.custom_tag).toBe('alpha');
  });

  it('satisfies status_<dim> and status_<metric_type> === R iff >=1 matching item has rmn_item === R, and preserves UPPER_BOUND values verbatim', () => {
    const richPayload: Stage4Payload = {
      evidence: [
        { id: 'E1', quote: 'Inference latency < 100 ms on Jetson Nano.', location: 'Section 4.1', quote_verified: 'EXACT' },
        { id: 'E2', quote: 'Trial ran continuously for 14 days.', location: 'Section 5.1', quote_verified: 'EXACT' },
        { id: 'E3', quote: '256 kB SRAM budget; STM32 enclosure 80x50 mm; MQTT over Wi-Fi.', location: 'Section 3.1', quote_verified: 'EXACT' },
      ],
      fields: {
        twin_label: { codes: ['DT_SELF'], evidence_ids: ['E1'] },
        domain: { codes: ['MANUF'], evidence_ids: ['E1'] },
        hardware_units: {
          status: 'CODED',
          items: [
            { unit_id: 'H1', model_verbatim: 'Jetson Nano', spec_verbatim: '4 GB RAM', cost_verbatim: 'USD 99', tier: 'ACCEL', role: 'TWIN_HOST', evidence_ids: ['E1'] },
            { unit_id: 'H2', model_verbatim: 'Lab PC', spec_verbatim: '32 GB RAM', cost_verbatim: '', tier: 'EDGE_SERVER', role: 'NON_TWIN_COMPUTE', evidence_ids: ['E1'] },
          ],
        },
        runtime_measurements: {
          status: 'CODED',
          items: [
            {
              dimension: 'LATENCY',
              metric_type: 'LAT_STEP',
              metric_verbatim: 'inference latency',
              value: '< 100',
              unit: 'ms',
              statistic: 'UPPER_BOUND',
              scope: 'MODEL',
              measured_on: 'TARGET',
              phase: 'RUNTIME',
              device_ref: 'H1',
              configuration: 'INT8',
              deployed: true,
              location: 'Section 4.1',
              evidence_ids: ['E1'],
            },
            {
              dimension: 'MEMORY',
              metric_type: 'MEM_RAM',
              metric_verbatim: 'read from figure only',
              value: '',
              unit: 'MB',
              statistic: 'MAX',
              scope: 'DEVICE',
              measured_on: 'TARGET',
              phase: 'RUNTIME',
              device_ref: 'H1',
              configuration: 'INT8',
              deployed: false,
              location: 'Fig. 4',
              evidence_ids: ['E1'],
            },
            {
              dimension: 'ENERGY', metric_type: 'EN_POWER', metric_verbatim: 'PC host power',
              value: '45', unit: 'W', statistic: 'MEAN', scope: 'END_TO_END', measured_on: 'HOST',
              phase: 'TRAINING', device_ref: 'H2', configuration: 'baseline', deployed: false,
              location: 'Table 2', evidence_ids: ['E1'],
            },
          ],
        },
        resource_budget: { status: 'CODED', items: [{ resource: 'SRAM', limit_value: '256', unit: 'kB', evidence_ids: ['E3'] }] },
        physical_footprint: { status: 'CODED', items: [{ kind: 'SIZE', value: '80x50', unit: 'mm', device_ref: 'H1', location: 'Section 3.1', evidence_ids: ['E3'] }] },
        protocols: { status: 'CODED', items: [{ name_verbatim: 'MQTT', layer: 'APPLICATION', evidence_ids: ['E3'] }] },
        trial_duration: { status: 'CODED', value: '14', unit: 'days', single_run: false, location: 'Section 5.1', evidence_ids: ['E2'] },
        models: {
          status: 'CODED',
          items: [{
            name_verbatim: '2-layer LSTM', family: 'NN_RNN', function: 'FORECAST', role: 'DEPLOYED', host: 'EDGE',
            device_ref: 'H1', model_update: 'STATIC', accuracy_reporting: 'ON_TARGET',
            accuracy_metric_verbatim: 'RMSE 0.5', asset_nature: 'PHYSICAL', evidence_ids: ['E1'],
          }],
        },
      },
    };

    const records: readonly CodingExportPaperRecord[] = [
      { recordId: 'rec-pv', bibtexKey: 'pv2026', coderType: 'AI', codebookVersion: '2.3.0', payload: pvInverterPayload, derived: deriveCodingVariables(pvInverterPayload, codebook230) },
      { recordId: 'rec-rich', bibtexKey: 'rich2026', coderType: 'AI', codebookVersion: '2.3.0', payload: richPayload, derived: deriveCodingVariables(richPayload, codebook230) },
    ];

    const longRows = parseCsvRows(generateCodingLongCsv(records, codebook230));
    const wideRows = parseCsvRows(generateCodingWideCsv(records, codebook230));
    const suppRows = parseCsvRows(generateEvidenceSupplementCsv(records));

    // Check every subfield & UPPER_BOUND preservation on rec-rich
    const ubRow = longRows.find((r) => r.paper_id === 'rec-rich' && r.field_id === 'runtime_measurements' && r.statistic === 'UPPER_BOUND');
    expect(ubRow?.value).toBe('< 100');
    expect(ubRow?.rmn_item).toBe('R');
    expect(ubRow?.rmn_item_reason).toBe('');
    expect(ubRow?.deployed).toBe('true');

    const chartRow = longRows.find((r) => r.paper_id === 'rec-rich' && r.field_id === 'runtime_measurements' && r.dimension === 'MEMORY');
    expect(chartRow?.rmn_item).toBe('M');
    expect(chartRow?.rmn_item_reason).toBe('CHART_ONLY');

    const hostRow = longRows.find((r) => r.paper_id === 'rec-rich' && r.field_id === 'runtime_measurements' && r.dimension === 'ENERGY');
    expect(hostRow?.rmn_item).toBe('M');
    expect(hostRow?.rmn_item_reason).toContain('MEASURED_ON_HOST');
    expect(hostRow?.rmn_item_reason).toContain('PHASE_TRAINING');
    expect(hostRow?.rmn_item_reason).toContain('END_TO_END');
    expect(hostRow?.rmn_item_reason).toContain('NOT_TWIN_HOST');
    expect(hostRow?.rmn_item_reason).toContain('NOT_EDGE_TIER');

    // trial_duration in wide, long, and evidence_supplement
    const richWide = wideRows.find((r) => r.paper_id === 'rec-rich')!;
    expect(richWide.trial_duration_status).toBe('CODED');
    expect(richWide.trial_duration_value).toBe('14');
    expect(richWide.trial_duration_unit).toBe('days');
    expect(richWide.trial_duration_single_run).toBe('0');
    expect(richWide.trial_duration_location).toBe('Section 5.1');
    expect(richWide.trial_duration_verbatim).toBe('Trial ran continuously for 14 days.');

    const richTdLong = longRows.find((r) => r.paper_id === 'rec-rich' && r.field_id === 'trial_duration')!;
    expect(richTdLong.code).toBe('CODED');
    expect(richTdLong.value).toBe('14');
    expect(richTdLong.unit).toBe('days');
    expect(richTdLong.single_run).toBe('false');
    expect(richTdLong.location).toBe('Section 5.1');

    expect(suppRows.some((r) => r.paper_id === 'rec-rich' && r.field_id === 'trial_duration' && r.code === '14 days')).toBe(true);

    // Identity check across EVERY study, EVERY dimension, and EVERY metric_type
    for (const wide of wideRows) {
      const studyRuntimeRows = longRows.filter(
        (r) => r.paper_id === wide.paper_id && r.field_id === 'runtime_measurements' && r.item_index !== '0'
      );
      for (const dim of RUNTIME_DIMENSIONS_V2) {
        const matching = studyRuntimeRows.filter((r) => r.dimension === dim);
        const expected = matching.length === 0 ? 'N' : matching.some((r) => r.rmn_item === 'R') ? 'R' : 'M';
        expect(wide[`status_${dim}`], `${wide.paper_id} status_${dim}`).toBe(expected);
      }
      for (const mt of V2_METRIC_TYPES) {
        const matching = studyRuntimeRows.filter((r) => r.metric_type === mt);
        const expected = matching.length === 0 ? 'N' : matching.some((r) => r.rmn_item === 'R') ? 'R' : 'M';
        expect(wide[`status_${mt}`], `${wide.paper_id} status_${mt}`).toBe(expected);
      }
    }
  });
});
