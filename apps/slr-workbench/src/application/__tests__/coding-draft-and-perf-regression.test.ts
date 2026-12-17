import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { evaluateCodingPayload } from '@/domain/coding/evaluate';
import type { CodingRecordEntity, Stage4Payload } from '@/domain/coding/types';
import type { CodebookDef } from '@/domain/coding/validate';
import { CodingFieldsFooter } from '@/ui/screens/coding/CodingFieldsHeader';
import { CodingFieldsPane } from '@/ui/screens/coding/CodingFieldsPane';
import { formatIncompleteOrInvalidSaveMessage } from '@/ui/screens/coding/coding-save-feedback';
import type { CodingWorkbenchItem } from '@/ui/screens/coding/types';
import { extractRenderedText, mockCodingItem, mockItem } from './fixtures/rendered-labels-fixtures';

const codebook230 = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../../../docs/codebook_v2_draft.json'), 'utf8')
) as CodebookDef;

describe('Coding draft preservation, save feedback contrast, and typing latency regressions', () => {
  it('prioritizes INCOMPLETE_REQUIRED_SUBFIELD flags over preceding UNVERIFIED_QUOTE warnings', () => {
    const base = mockCodingItem.codingRecord as unknown as CodingRecordEntity;
    const savedIncomplete: CodingRecordEntity = {
      ...base,
      coderType: 'HUMAN',
      status: 'INCOMPLETE',
      validation: {
        status: 'INCOMPLETE',
        unverifiedQuotes: ['E9'],
        flags: [
          {
            fieldId: 'runtime_measurements',
            rule: 'UNVERIFIED_QUOTE',
            message: "Item in 'runtime_measurements' references unverified quote 'E9'.",
            severity: 'WARNING',
          },
          {
            fieldId: 'runtime_measurements',
            rule: 'UNVERIFIED_QUOTE',
            message: "Item in 'runtime_measurements' references unverified quote 'E9'.",
            severity: 'WARNING',
          },
          {
            fieldId: 'resource_budget',
            rule: 'UNVERIFIED_QUOTE',
            message: "Item in 'resource_budget' references unverified quote 'E9'.",
            severity: 'WARNING',
          },
          {
            fieldId: 'runtime_measurements',
            rule: 'INCOMPLETE_REQUIRED_SUBFIELD',
            message: 'runtime_measurements row 3 is missing required metric_type.',
            severity: 'WARNING',
          },
          {
            fieldId: 'runtime_measurements',
            rule: 'INCOMPLETE_REQUIRED_SUBFIELD',
            message: 'runtime_measurements row 3 is missing required statistic.',
            severity: 'WARNING',
          },
          {
            fieldId: 'runtime_measurements',
            rule: 'INCOMPLETE_REQUIRED_SUBFIELD',
            message: 'runtime_measurements row 3 is missing required scope.',
            severity: 'WARNING',
          },
          {
            fieldId: 'runtime_measurements',
            rule: 'INCOMPLETE_REQUIRED_SUBFIELD',
            message: 'runtime_measurements row 3 is missing required deployed.',
            severity: 'WARNING',
          },
          {
            fieldId: 'runtime_measurements',
            rule: 'INCOMPLETE_REQUIRED_SUBFIELD',
            message: 'runtime_measurements row 3 is missing required metric_verbatim.',
            severity: 'WARNING',
          },
          {
            fieldId: 'runtime_measurements',
            rule: 'INCOMPLETE_REQUIRED_SUBFIELD',
            message: 'runtime_measurements row 3 is missing required device_ref.',
            severity: 'WARNING',
          },
        ],
      },
    };

    const msg = formatIncompleteOrInvalidSaveMessage(savedIncomplete);
    expect(msg).toContain('Your edits are kept in the form.');
    expect(msg).toContain('runtime_measurements row 3 is missing required metric_type.');
    expect(msg).toContain('runtime_measurements row 3 is missing required metric_verbatim.');
    expect(msg).toContain('(+1 more)');
    expect(msg).not.toContain("references unverified quote 'E9'");

    const savedInvalid: CodingRecordEntity = {
      ...base,
      coderType: 'HUMAN',
      status: 'INVALID',
      validation: {
        status: 'INVALID',
        unverifiedQuotes: ['E9'],
        flags: [
          {
            fieldId: 'runtime_measurements',
            rule: 'UNVERIFIED_QUOTE',
            message: "Item in 'runtime_measurements' references unverified quote 'E9'.",
            severity: 'WARNING',
          },
          {
            fieldId: 'runtime_measurements',
            rule: 'CONSISTENCY_VIOLATION',
            message: 'Invalid scope combination.',
            severity: 'ERROR',
          },
        ],
      },
    };
    const invalidMsg = formatIncompleteOrInvalidSaveMessage(savedInvalid);
    expect(invalidMsg).toContain('Save failed (INVALID)');
    expect(invalidMsg).toContain('Invalid scope combination.');
    expect(invalidMsg).not.toContain("references unverified quote 'E9'");
  });

  it('renders 1-click saved draft recovery banner and incomplete required subfield list without raw snake_case leaks', () => {
    const base = mockCodingItem.codingRecord as unknown as CodingRecordEntity;
    const savedDraft: CodingRecordEntity = {
      ...base,
      id: 'cr-incomplete-draft',
      coderType: 'HUMAN',
      status: 'INCOMPLETE',
      payload: {
        evidence: [{ id: 'E1', quote: 'STM32H743ZI runs twin', location: 'Sec 3' }],
        fields: {
          hardware_units: {
            status: 'CODED',
            items: [{ unit_id: 'H1', model_verbatim: 'STM32H743ZI', tier: 'MCU', role: 'TWIN_HOST', evidence_ids: ['E1'] }],
          },
          runtime_measurements: {
            status: 'CODED',
            items: [{ dimension: 'LATENCY', evidence_ids: ['E1'] }],
          },
        },
      },
    };
    const itemWithAi: CodingWorkbenchItem = {
      record: mockItem.record as unknown as CodingWorkbenchItem['record'],
      hasFullText: true,
      fullTextSnippet: 'Sample text',
      codebook: codebook230,
      codingRecord: {
        ...base,
        codebookVersion: '2.3.0',
        payload: savedDraft.payload,
      },
      blindHumanRecord: savedDraft,
    };

    const html = renderToString(
      React.createElement(CodingFieldsPane, {
        item: itemWithAi,
        codebook: codebook230,
        hideAiForBlindMode: false,
        savedIncompleteDraft: savedDraft,
      })
    );

    expect(html).toContain('data-testid="coding-incomplete-draft-banner"');
    expect(html).toContain('data-testid="coding-load-saved-draft-btn"');
    expect(html).toContain('Load saved draft');
    expect(html).toContain('data-testid="coding-incomplete-flags-box"');
    expect(html).toContain('runtime_measurements row 1 is missing required metric_type.');

    const text = extractRenderedText(html);
    const upperMatches = [...text.matchAll(/\b[A-Z][A-Z0-9]+_[A-Z0-9_]+\b/g)].map((m) => m[0]);
    const lowerMatches = [...text.matchAll(/\b[a-z]+_[a-z_]+\b/g)].map((m) => m[0]);
    expect([...upperMatches, ...lowerMatches]).toEqual([]);
  });

  it('uses solid high-contrast error tokens on the save error banner', () => {
    const html = renderToString(
      React.createElement(CodingFieldsFooter, {
        shortId: 'JNP8Y7AR',
        dirty: true,
        isSaving: false,
        disabled: false,
        saveError: 'Saved as an incomplete draft.',
        onDismissSaveError: () => {},
        onSave: () => {},
      })
    );
    expect(html).toContain('data-testid="coding-save-error-banner"');
    expect(html).toContain('bg-status-error-bg');
    expect(html).toContain('text-status-error-text');
    expect(html).toContain('border-status-error-border');
    expect(html).not.toContain('bg-status-exclude-bg/20');
  });

  it('evaluates derived variables and incomplete subfields fast with verifyQuotes=false', () => {
    const evidence = Array.from({ length: 20 }, (_, i) => ({
      id: `E${i + 1}`,
      quote: `Latency measurement segment ${i + 1} measured on edge controller with deterministic step.`,
      location: `Section ${i + 1}`,
    }));
    const payload: Stage4Payload = {
      evidence,
      fields: {
        twin_label: { codes: ['DT_SELF'], evidence_ids: ['E1'] },
        hardware_units: {
          status: 'CODED',
          items: [{ unit_id: 'H1', model_verbatim: 'Jetson Orin', tier: 'SBC', role: 'TWIN_HOST', evidence_ids: ['E2'] }],
        },
        runtime_measurements: {
          status: 'CODED',
          items: [
            {
              dimension: 'LATENCY',
              metric_type: 'LAT_STEP',
              metric_verbatim: 'Step time',
              value: '1.25',
              unit: 'ms',
              statistic: 'MEAN',
              scope: 'DEVICE',
              measured_on: 'TARGET',
              phase: 'RUNTIME',
              deployed: true,
              device_ref: 'H1',
              location: 'Sec 4',
              evidence_ids: ['E3', 'E4'],
            },
            { dimension: 'MEMORY', evidence_ids: ['E5'] },
          ],
        },
      },
    };

    const start = performance.now();
    const res = evaluateCodingPayload({
      payload,
      codebook: codebook230,
      fullText: '',
      verifyQuotes: false,
      allowIncomplete: true,
    });
    const elapsedMs = performance.now() - start;

    expect(res.derived.status_LATENCY).toBe('R');
    expect(res.validation.status).toBe('INCOMPLETE');
    expect(res.incompleteSubfields.some((s) => s.fieldId === 'runtime_measurements' && s.subfield === 'metric_type')).toBe(true);
    expect(elapsedMs).toBeLessThan(50);
  });
});
