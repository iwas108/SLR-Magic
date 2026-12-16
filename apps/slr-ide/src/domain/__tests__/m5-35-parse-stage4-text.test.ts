import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildCleanStage4ExportPayload,
  buildCodingJsonFileName,
  checkStage4PayloadStructure,
  countDraftContent,
  parseStage4PayloadText,
  serializeStage4PayloadForExport,
  summarizeStage4Import,
} from '../coding/parse-stage4-text';
import type { Stage4Payload } from '../coding/types';
import type { CodebookDef } from '../coding/validate';

const codebook230 = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../../../docs/codebook_v2_draft.json'), 'utf8')
) as CodebookDef;

describe('M5.35 parseStage4PayloadText, checkStage4PayloadStructure, summarizeStage4Import, countDraftContent', () => {
  it('parses fenced and unfenced JSON, strips quote_verified/page/similarity, and rejects malformed inputs', () => {
    const fenced = [
      '```json',
      JSON.stringify({
        evidence: [
          {
            id: 'E1',
            quote: 'Digital twin runs on FPGA',
            location: 'Sec 2',
            quote_verified: 'EXACT',
            page: 4,
            similarity: 1.0,
          },
        ],
        fields: {
          twin_label: { codes: ['DT_SELF'], evidence_ids: ['E1'] },
        },
      }),
      '```',
    ].join('\n');

    const res = parseStage4PayloadText(fenced);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.evidence).toHaveLength(1);
    expect(res.value.evidence[0]!.quote_verified).toBeUndefined();
    expect(res.value.evidence[0]!.page).toBeUndefined();
    expect((res.value.evidence[0]! as unknown as Record<string, unknown>).similarity).toBeUndefined();

    // Missing evidence defaults to empty array
    const noEvRes = parseStage4PayloadText(JSON.stringify({ fields: {} }));
    expect(noEvRes.ok).toBe(true);
    if (noEvRes.ok) {
      expect(noEvRes.value.evidence).toEqual([]);
    }

    // Parse errors and root / fields / evidence type errors
    expect(parseStage4PayloadText('{ broken json').ok).toBe(false);
    expect(parseStage4PayloadText('null').ok).toBe(false);
    expect(parseStage4PayloadText('[1, 2]').ok).toBe(false);
    expect(parseStage4PayloadText('"str"').ok).toBe(false);
    expect(parseStage4PayloadText(JSON.stringify({})).ok).toBe(false);
    expect(parseStage4PayloadText(JSON.stringify({ fields: [] })).ok).toBe(false);
    expect(parseStage4PayloadText(JSON.stringify({ fields: 'no' })).ok).toBe(false);
    expect(parseStage4PayloadText(JSON.stringify({ evidence: 'not-array', fields: {} })).ok).toBe(false);
    expect(parseStage4PayloadText(JSON.stringify({ evidence: [null], fields: {} })).ok).toBe(false);
    expect(parseStage4PayloadText(JSON.stringify({ evidence: [['arr']], fields: {} })).ok).toBe(false);
    expect(parseStage4PayloadText(JSON.stringify({ evidence: ['str'], fields: {} })).ok).toBe(false);
  });

  it('checks structural validity of evidence entries, unique IDs, and dangling evidence_ids', () => {
    const validPayload: Stage4Payload = {
      evidence: [{ id: 'E1', quote: 'Valid quote', location: 'Sec 1' }],
      fields: {
        twin_label: { codes: ['DT_SELF'], evidence_ids: ['E1'] },
        hardware_units: {
          status: 'CODED',
          items: [{ unit_id: 'H1', evidence_ids: ['E1'] }],
        },
      },
    };
    expect(checkStage4PayloadStructure(validPayload)).toEqual([]);

    const invalidPayload = {
      evidence: [
        { id: 'E1', quote: 'First quote', location: 'Sec 1' },
        { id: 'E1', quote: 'Duplicate ID quote', location: 'Sec 2' },
        { id: '', quote: 'Missing id', location: 'Sec 3' },
        { id: 123, quote: null, location: undefined },
      ],
      fields: {
        bad_null: null,
        bad_arr: [],
        bad_prim: 'str',
        twin_label: { codes: ['DT_SELF'], evidence_ids: ['E99', 42] },
        no_eids_scalar: { codes: ['NR'] },
        hardware_units: {
          status: 'CODED',
          items: [
            { unit_id: 'H1', evidence_ids: ['E88', null] },
            { unit_id: 'H2' },
          ],
        },
      },
    } as unknown as Stage4Payload;

    const errors = checkStage4PayloadStructure(invalidPayload);
    expect(errors.some((e) => e.includes('Duplicate evidence id "E1"'))).toBe(true);
    expect(errors.some((e) => e.includes('Evidence entry #3'))).toBe(true);
    expect(errors.some((e) => e.includes('Evidence entry #4'))).toBe(true);
    expect(errors.some((e) => e.includes('Field "bad_null" must be a JSON object'))).toBe(true);
    expect(errors.some((e) => e.includes('Field "bad_arr" must be a JSON object'))).toBe(true);
    expect(errors.some((e) => e.includes('Field "bad_prim" must be a JSON object'))).toBe(true);
    expect(errors.some((e) => e.includes('Field "twin_label" references unknown evidence id "E99"'))).toBe(true);
    expect(errors.some((e) => e.includes('Field "hardware_units" row 1 references unknown evidence id "E88"'))).toBe(true);
  });

  it('summarizes import against codebook and counts existing draft content', () => {
    const payload: Stage4Payload = {
      evidence: [{ id: 'E1', quote: 'Quote', location: 'Sec 1' }],
      fields: {
        twin_label: { codes: ['DT_SELF'], evidence_ids: ['E1'] },
        hardware_units: {
          status: 'CODED',
          items: [{ unit_id: 'H1', evidence_ids: ['E1'] }],
        },
        runtime_measurements: { codes: ['NOT_AN_ITEM_LIST'] } as unknown as Stage4Payload['fields'][string],
        extra_custom_field: { codes: ['X'], evidence_ids: [] },
      },
    };

    const summary = summarizeStage4Import(payload, codebook230);
    expect(summary.totalCodebookFields).toBe(18);
    expect(summary.recognizedFieldCount).toBe(3);
    expect(summary.unknownFieldIds).toEqual(['extra_custom_field']);
    expect(summary.missingFieldIds).toContain('models');
    expect(summary.evidenceCount).toBe(1);
    expect(summary.itemCountsByField).toEqual({ hardware_units: 1 });

    // countDraftContent covers empty, item_list NR/items, scalar codes, and measurement status/value/single_run
    expect(countDraftContent({ evidence: [], fields: {} })).toEqual({
      codedFieldCount: 0,
      evidenceCount: 0,
    });
    const draftCounts = countDraftContent({
      evidence: [{ id: 'E1', quote: 'q', location: 'l' }],
      fields: {
        null_entry: null as unknown as Stage4Payload['fields'][string],
        prim_entry: 'x' as unknown as Stage4Payload['fields'][string],
        empty_list: { status: 'CODED', items: [] },
        nr_list: { status: 'NR', items: [] },
        filled_list: { status: 'CODED', items: [{ unit_id: 'H1', evidence_ids: [] }] },
        empty_scalar: { codes: [], evidence_ids: [] },
        filled_scalar: { codes: ['DT_SELF'], evidence_ids: [] },
        nr_meas: { status: 'NR', value: '', evidence_ids: [] },
        val_meas: { status: 'CODED', value: '10', evidence_ids: [] },
        single_meas: { status: 'CODED', value: '', single_run: true, evidence_ids: [] },
        empty_meas: { status: 'CODED', value: '', single_run: false, evidence_ids: [] },
        non_str_meas: { status: 'CODED', value: undefined, evidence_ids: [] },
        other_obj: {} as unknown as Stage4Payload['fields'][string],
      },
    });
    expect(draftCounts).toEqual({ codedFieldCount: 6, evidenceCount: 1 });
  });

  it('builds clean export payloads without verification metadata, round-trips cleanly, and formats filenames', () => {
    const payloadWithMeta = {
      evidence: [
        {
          id: 'E1',
          quote: 'Digital twin runs on FPGA',
          location: 'Sec 2',
          quote_verified: 'EXACT' as const,
          page: 4,
          similarity: 1.0,
        },
      ],
      fields: {
        twin_label: { codes: ['DT_SELF'], evidence_ids: ['E1'] },
      },
    } as unknown as Stage4Payload;

    const clean = buildCleanStage4ExportPayload(payloadWithMeta);
    expect(clean).toEqual({
      evidence: [{ id: 'E1', quote: 'Digital twin runs on FPGA', location: 'Sec 2' }],
      fields: {
        twin_label: { codes: ['DT_SELF'], evidence_ids: ['E1'] },
      },
    });
    expect('quote_verified' in clean.evidence[0]!).toBe(false);
    expect('page' in clean.evidence[0]!).toBe(false);
    expect('similarity' in (clean.evidence[0]! as unknown as Record<string, unknown>)).toBe(false);

    const serialized = serializeStage4PayloadForExport(payloadWithMeta);
    expect(serialized.endsWith('\n')).toBe(true);
    const reparsed = parseStage4PayloadText(serialized);
    expect(reparsed.ok).toBe(true);
    if (reparsed.ok) {
      expect(checkStage4PayloadStructure(reparsed.value)).toEqual([]);
      expect(reparsed.value).toEqual(clean);
    }

    const emptySerialized = serializeStage4PayloadForExport({ evidence: [], fields: {} });
    expect(JSON.parse(emptySerialized)).toEqual({ evidence: [], fields: {} });

    expect(buildCodingJsonFileName('rec-0000C03MCFHH')).toBe('coding-C03MCFHH.json');
    expect(buildCodingJsonFileName('id/with:..12')).toBe('coding-ith12.json');
    expect(buildCodingJsonFileName('')).toBe('coding-record.json');
    expect(buildCodingJsonFileName('///!!!///')).toBe('coding-record.json');
  });
});
