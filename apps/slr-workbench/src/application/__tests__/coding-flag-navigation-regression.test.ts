import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { CodingRecordEntity, Stage4FieldEntry, Stage4Payload } from '@/domain/coding/types';
import type { CodebookDef } from '@/domain/coding/validate';
import { CodingFieldsPane } from '@/ui/screens/coding/CodingFieldsPane';
import { CodingReaderPane } from '@/ui/screens/coding/CodingReaderPane';
import { resolveFlagNavigationTarget } from '@/ui/screens/coding/coding-flag-navigation';
import type { CodingWorkbenchItem } from '@/ui/screens/coding/types';
import { extractRenderedText, mockCodingItem, mockItem } from './fixtures/rendered-labels-fixtures';

const codebook230 = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../../../docs/codebook_v2_draft.json'), 'utf8')
) as CodebookDef;

function buildSamplePayload(): Stage4Payload {
  const fields: Record<string, Stage4FieldEntry> = {};
  for (const f of codebook230.fields) {
    if (f.type === 'item_list') fields[f.id] = { status: 'NR', items: [] };
    else if (f.type === 'measurement') fields[f.id] = { status: 'NR', value: '', unit: '', single_run: false, evidence_ids: [] };
    else {
      const code = f.codes?.[0]?.code ?? 'NR';
      fields[f.id] = { codes: [code], evidence_ids: ['E1'], ...(code === 'OTHER' ? { other_text: 'custom' } : {}) };
    }
  }
  return {
    evidence: [
      { id: 'E1', quote: 'Verified base quote.', location: 'Sec I', quote_verified: 'EXACT' },
      { id: 'E10', quote: 'Unverified runtime quote.', location: 'Fig 2', quote_verified: 'UNVERIFIED' },
      { id: 'E16', quote: 'Main bench power supply.', location: 'Fig 12', quote_verified: 'CHECK_IN_PDF_VISUAL' },
      { id: 'E20', quote: Array.from({ length: 54 }, (_, i) => `w${i + 1}`).join(' '), location: 'Sec 2', quote_verified: 'EXACT' },
      { id: 'E21', quote: 'Model row 1 params.', location: 'Table I', quote_verified: 'CHECK_IN_PDF_VISUAL' },
      { id: 'E22', quote: 'Model row 2 params.', location: 'Fig 3', quote_verified: 'CHECK_IN_PDF_VISUAL' },
    ],
    fields: {
      ...fields,
      power_source: { codes: ['MAINS'], evidence_ids: ['E16'] },
      data_model: { ...(fields['data_model'] as { codes: string[] }), evidence_ids: ['E20'] },
      trial_duration: { status: 'CODED', value: '2', unit: 'h', single_run: false, location: 'Sec 4', evidence_ids: ['E1'] },
      runtime_measurements: {
        status: 'CODED',
        items: [
          { dimension: 'LATENCY', evidence_ids: ['E10'] },
          { dimension: 'ENERGY', evidence_ids: ['E10'] },
          { dimension: 'MEMORY', evidence_ids: ['E1'] },
        ],
      },
      models: {
        status: 'CODED',
        items: [
          { name_verbatim: 'M1', family: 'OTHER', function: 'STATE_ESTIMATION', role: 'DEPLOYED', evidence_ids: ['E21'] },
          { name_verbatim: 'M2', family: 'OTHER', function: 'CONTROL', role: 'DEPLOYED', evidence_ids: ['E22'] },
        ],
      },
    },
  };
}

describe('Coding clickable flag navigation regressions', () => {
  it('resolves choice, item-list, duplicate-row, quote-length, incomplete-subfield, and EC-6 targets accurately', () => {
    const payload = buildSamplePayload();

    expect(
      resolveFlagNavigationTarget(
        { fieldId: 'power_source', rule: 'UNVERIFIED_QUOTE', message: "Field 'power_source' references unverified quote 'E16'.", severity: 'WARNING' },
        payload,
        0
      )
    ).toEqual({ fieldId: 'power_source', rowIndex: undefined, subfield: undefined, evidenceId: 'E16' });

    expect(
      resolveFlagNavigationTarget(
        { fieldId: 'models', rule: 'UNVERIFIED_QUOTE', message: "Item in 'models' references unverified quote 'E22'.", severity: 'WARNING' },
        payload,
        0
      )
    ).toEqual({ fieldId: 'models', rowIndex: 1, subfield: undefined, evidenceId: 'E22' });

    expect(
      resolveFlagNavigationTarget(
        { fieldId: 'runtime_measurements', rule: 'UNVERIFIED_QUOTE', message: "Item in 'runtime_measurements' references unverified quote 'E10'.", severity: 'WARNING' },
        payload,
        0
      ).rowIndex
    ).toBe(0);
    expect(
      resolveFlagNavigationTarget(
        { fieldId: 'runtime_measurements', rule: 'UNVERIFIED_QUOTE', message: "Item in 'runtime_measurements' references unverified quote 'E10'.", severity: 'WARNING' },
        payload,
        1
      ).rowIndex
    ).toBe(1);

    expect(
      resolveFlagNavigationTarget(
        { rule: 'QUOTE_LENGTH_EXCEEDED', message: "Evidence quote 'E20' exceeds limit of 50 words (got 54).", severity: 'WARNING' },
        payload,
        0
      )
    ).toEqual({ fieldId: 'data_model', rowIndex: undefined, subfield: undefined, evidenceId: 'E20' });

    expect(
      resolveFlagNavigationTarget(
        { fieldId: 'runtime_measurements', rule: 'INCOMPLETE_REQUIRED_SUBFIELD', message: 'runtime_measurements row 3 is missing required metric_type.', severity: 'WARNING' },
        payload,
        0
      )
    ).toEqual({ fieldId: 'runtime_measurements', rowIndex: 2, subfield: 'metric_type', evidenceId: undefined });

    expect(
      resolveFlagNavigationTarget(
        { fieldId: 'models', rule: 'OTHER_REQUIRES_TEXT', message: "Item in 'models' has subfield 'family' = OTHER (needs review).", severity: 'WARNING' },
        payload,
        1
      )
    ).toEqual({ fieldId: 'models', rowIndex: 1, subfield: 'family', evidenceId: undefined });

    expect(
      resolveFlagNavigationTarget(
        { rule: 'NO_R_DESPITE_EC6', message: 'Paper met EC-6 but no R achieved.', severity: 'WARNING' },
        payload,
        0
      ).fieldId
    ).toBe('runtime_measurements');
  });

  it('renders clickable flag buttons and DOM anchors across CodingFieldsPane and CodingReaderPane without raw snake_case leaks', () => {
    const payload = buildSamplePayload();
    const base = mockCodingItem.codingRecord as unknown as CodingRecordEntity;
    const record: CodingRecordEntity = {
      ...base,
      coderType: 'HUMAN',
      codebookVersion: '2.3.0',
      status: 'VALID_WITH_FLAGS',
      payload,
    };
    const item: CodingWorkbenchItem = {
      record: mockItem.record as unknown as CodingWorkbenchItem['record'],
      hasFullText: true,
      fullTextSnippet: 'Sample fulltext',
      codebook: codebook230,
      codingRecord: record,
      blindHumanRecord: record,
    };

    const paneHtml = renderToString(
      React.createElement(CodingFieldsPane, { item, codebook: codebook230, maxQuoteWords: 50, hideAiForBlindMode: false })
    );
    expect(paneHtml).toContain('data-testid="coding-flag-jump-btn"');
    expect(paneHtml).toContain('data-field-card="power_source"');
    expect(paneHtml).toContain('data-field-card="runtime_measurements"');
    expect(paneHtml).toContain('data-field-card="trial_duration"');
    expect(paneHtml).toContain('data-evidence-id="E16"');
    expect(paneHtml).toContain('data-evidence-id="E22"');

    const text = extractRenderedText(paneHtml);
    expect([...text.matchAll(/\b[A-Z][A-Z0-9]+_[A-Z0-9_]+\b/g)]).toEqual([]);
    expect([...text.matchAll(/\b[a-z]+_[a-z_]+\b/g)]).toEqual([]);

    const emptyReader = renderToString(React.createElement(CodingReaderPane, { item: null }));
    expect(emptyReader).toContain('No paper selected');

    const populatedReader = renderToString(React.createElement(CodingReaderPane, { item }));
    expect(populatedReader).toContain('Evidence (6)');
  });
});
