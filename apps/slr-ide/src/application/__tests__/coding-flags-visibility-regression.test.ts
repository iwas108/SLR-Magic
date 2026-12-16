import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { CodingRecordEntity, Stage4FieldEntry, Stage4Payload } from '@/domain/coding/types';
import type { CodebookDef } from '@/domain/coding/validate';
import { CodingFieldsHeader } from '@/ui/screens/coding/CodingFieldsHeader';
import { CodingFieldsPane } from '@/ui/screens/coding/CodingFieldsPane';
import { formatQueueValidationTooltip, resolveDisplayedValidation } from '@/ui/screens/coding/coding-save-feedback';
import type { CodingWorkbenchItem } from '@/ui/screens/coding/types';
import { extractRenderedText, mockCodingItem, mockItem } from './fixtures/rendered-labels-fixtures';

const codebook230 = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../../../docs/codebook_v2_draft.json'), 'utf8')
) as CodebookDef;

function buildValidBaseFields(codebook: CodebookDef): Record<string, Stage4FieldEntry> {
  const fields: Record<string, Stage4FieldEntry> = {};
  for (const f of codebook.fields) {
    if (f.type === 'item_list') {
      fields[f.id] = { status: 'NR', items: [] };
    } else if (f.type === 'measurement') {
      fields[f.id] = { status: 'NR', value: '', unit: '', single_run: false, evidence_ids: [] };
    } else {
      const code = f.codes?.[0]?.code ?? 'NR';
      fields[f.id] = {
        codes: [code],
        evidence_ids: ['E1'],
        ...(code === 'OTHER' ? { other_text: 'custom' } : {}),
      };
    }
  }
  return fields;
}

describe('Coding Valid-with-flags trigger visibility & sync regressions', () => {
  it('surfaces visual-check UNVERIFIED_QUOTE and QUOTE_LENGTH_EXCEEDED flags inline on CodingFieldsPane', () => {
    const fields = buildValidBaseFields(codebook230);
    const modelFamilyCode = codebook230.fields
      .find((f) => f.id === 'models')
      ?.item_fields?.family?.codes?.[0]?.code ?? 'NR';
    const fiftyFourWords = Array.from({ length: 54 }, (_, i) => `word${i + 1}`).join(' ');
    const payload: Stage4Payload = {
      evidence: [
        { id: 'E1', quote: 'Short verified quote.', location: 'Section I', quote_verified: 'EXACT' },
        { id: 'E16', quote: 'Figure 12 power supply', location: 'Fig. 12', quote_verified: 'CHECK_IN_PDF_VISUAL' },
        { id: 'E20', quote: fiftyFourWords, location: 'Section II', quote_verified: 'EXACT' },
        { id: 'E21', quote: 'State-space model params', location: 'Table I', quote_verified: 'CHECK_IN_PDF_VISUAL' },
        { id: 'E22', quote: 'Observer update law', location: 'Fig. 3', quote_verified: 'CHECK_IN_PDF_VISUAL' },
      ],
      fields: {
        ...fields,
        power_source: { codes: ['MAINS'], evidence_ids: ['E16'] },
        data_model: { ...(fields['data_model'] as { codes: string[] }), evidence_ids: ['E20'] },
        models: {
          status: 'CODED',
          items: [
            {
              name_verbatim: 'State-space DT',
              family: modelFamilyCode,
              function: 'STATE_ESTIMATION',
              role: 'DEPLOYED',
              host: 'EDGE',
              device_ref: 'NR',
              model_update: 'UPDATED_ON_EDGE',
              accuracy_reporting: 'ON_TARGET',
              accuracy_metric_verbatim: 'RMSE 1.2%',
              asset_nature: 'PHYSICAL',
              evidence_ids: ['E21', 'E22'],
            },
          ],
        },
      },
    };

    const base = mockCodingItem.codingRecord as unknown as CodingRecordEntity;
    const record: CodingRecordEntity = {
      ...base,
      id: '01M8CTTHX7XG4EA2Z76XWSAK2C',
      coderType: 'HUMAN',
      codebookVersion: '2.3.0',
      status: 'VALID_WITH_FLAGS',
      payload,
      validation: {
        status: 'VALID_WITH_FLAGS',
        unverifiedQuotes: ['E16', 'E21', 'E22'],
        flags: [
          { fieldId: 'power_source', rule: 'UNVERIFIED_QUOTE', message: "Field 'power_source' references unverified quote 'E16'.", severity: 'WARNING' },
          { fieldId: 'models', rule: 'UNVERIFIED_QUOTE', message: "Item in 'models' references unverified quote 'E21'.", severity: 'WARNING' },
          { fieldId: 'models', rule: 'UNVERIFIED_QUOTE', message: "Item in 'models' references unverified quote 'E22'.", severity: 'WARNING' },
          { rule: 'QUOTE_LENGTH_EXCEEDED', message: "Evidence quote 'E20' exceeds limit of 50 words (got 54).", severity: 'WARNING' },
        ],
      },
    };

    const item: CodingWorkbenchItem = {
      record: mockItem.record as unknown as CodingWorkbenchItem['record'],
      hasFullText: true,
      fullTextSnippet: 'Sample',
      codebook: codebook230,
      codingRecord: record,
      blindHumanRecord: record,
    };

    const html = renderToString(
      React.createElement(CodingFieldsPane, {
        item,
        codebook: codebook230,
        maxQuoteWords: 50,
        hideAiForBlindMode: true,
        coreFieldsOnly: true,
        blindHumanRecord: record,
      })
    );

    expect(html).toContain('Valid with flags');
    expect(html).not.toContain('>Valid<');
    expect(html).toContain('data-testid="coding-validation-flags-box"');
    expect(html.replace(/<!-- -->/g, '')).toContain('Validation &amp; consistency flags (5)');
    expect(html).toContain('No runtime dimension achieved R despite EC-6');
    expect(html).toContain("references unverified quote &#x27;E16&#x27;");
    expect(html).toContain("references unverified quote &#x27;E21&#x27;");
    expect(html).toContain("references unverified quote &#x27;E22&#x27;");
    expect(html).toContain("Evidence quote &#x27;E20&#x27; exceeds limit of 50 words (got 54).");
    expect(html).not.toContain('coding-incomplete-flags-box');

    const text = extractRenderedText(html);
    expect([...text.matchAll(/\b[A-Z][A-Z0-9]+_[A-Z0-9_]+\b/g)]).toEqual([]);
    expect([...text.matchAll(/\b[a-z]+_[a-z_]+\b/g)]).toEqual([]);
  });

  it('builds queue badge summary tooltips and expand toggle beyond 8 flags', () => {
    const base = mockCodingItem.codingRecord as unknown as CodingRecordEntity;
    expect(formatQueueValidationTooltip({ ...base, status: 'VALID' })).toBeUndefined();

    const tip = formatQueueValidationTooltip({
      ...base,
      status: 'VALID_WITH_FLAGS',
      validation: {
        status: 'VALID_WITH_FLAGS',
        unverifiedQuotes: ['E16', 'E21'],
        flags: [
          { fieldId: 'power_source', rule: 'UNVERIFIED_QUOTE', message: "Field 'power_source' references unverified quote 'E16'.", severity: 'WARNING' },
          { fieldId: 'models', rule: 'UNVERIFIED_QUOTE', message: "Item in 'models' references unverified quote 'E21'.", severity: 'WARNING' },
          { rule: 'QUOTE_LENGTH_EXCEEDED', message: "Evidence quote 'E20' exceeds limit of 50 words (got 54).", severity: 'WARNING' },
          { fieldId: 'models', rule: 'OTHER_REQUIRES_TEXT', message: "Item in 'models' has subfield 'family' = OTHER (needs review).", severity: 'WARNING' },
        ],
      },
    });
    expect(tip).toContain('4 flags:');
    expect(tip).toContain("quote 'E16'");
    expect(tip).toContain('(+1 more)');

    const manyFlags = Array.from({ length: 10 }, (_, i) => ({
      fieldId: 'models',
      rule: 'UNVERIFIED_QUOTE',
      message: `Item in 'models' references unverified quote 'E${i + 1}'.`,
      severity: 'WARNING' as const,
    }));
    const headerHtml = renderToString(
      React.createElement(CodingFieldsHeader, {
        codingRecord: base,
        activeCodebook: codebook230,
        hideAiForBlindMode: false,
        isHumanRecord: false,
        validationStatus: 'VALID_WITH_FLAGS',
        showFlags: manyFlags,
        derived: null,
      })
    );
    expect(headerHtml).toContain('data-testid="coding-toggle-all-flags-btn"');
    expect(headerHtml).toContain('Show all (10)');
  });

  it('does not leak hidden AI unverified quote flags in blind mode before a human record is saved', () => {
    const base = mockCodingItem.codingRecord as unknown as CodingRecordEntity;
    const aiCoding: CodingRecordEntity = {
      ...base,
      coderType: 'AI',
      status: 'VALID_WITH_FLAGS',
      validation: {
        status: 'VALID_WITH_FLAGS',
        unverifiedQuotes: ['E9'],
        flags: [{ fieldId: 'models', rule: 'UNVERIFIED_QUOTE', message: "Item references 'E9'.", severity: 'WARNING' }],
      },
    };
    const res = resolveDisplayedValidation({
      codingRecord: aiCoding,
      liveValidation: { status: 'VALID', flags: [], unverifiedQuotes: [] },
      draftPayload: { evidence: [], fields: {} },
      dirty: false,
      hideAiForBlindMode: true,
      isHumanRecord: false,
    });
    expect(res?.status).toBe('VALID');
    expect(res?.flags).toEqual([]);

    const emptyHtml = renderToString(
      React.createElement(CodingFieldsPane, { item: null, codebook: codebook230 })
    );
    expect(emptyHtml).toContain('Select a paper to review');
  });
});
