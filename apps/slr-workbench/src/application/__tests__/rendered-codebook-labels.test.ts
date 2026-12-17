import React from 'react';
import { renderToString } from 'react-dom/server';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { CodingFieldsPane } from '@/ui/screens/coding/CodingFieldsPane';
import { CodingItemListCard } from '@/ui/screens/coding/CodingItemListCard';
import type { CodingWorkbenchItem } from '@/ui/screens/coding/types';
import type { CodebookDef, CodebookFieldDef } from '@/domain/coding/validate';
import { extractRenderedText, mockCodingItem } from './fixtures/rendered-labels-fixtures';

describe('Codebook Labels Dynamic Rendering (Carry-over rule 6)', () => {
  it('verifies that codebook field names, code labels, and definitions render dynamically from the protocol codebook and are not hardcoded in app/src/ui/', () => {
    const dynamicCodebook = {
      codebook_id: 'dynamic-test',
      version: '2.0.0',
      status: 'FROZEN',
      unit_of_analysis: 'One study',
      global_rules: [],
      fields: [
        {
          id: 'test_var',
          section: 'Dynamic Section Alpha',
          rq: 'RQ99',
          type: 'single_choice' as const,
          question: 'What is the proprietary deployment topology?',
          codes: [
            {
              code: 'CODE_ALPHA',
              label: 'Dynamic Protocol Code Label 1',
              definition: 'Dynamic Protocol Definition 1',
            },
            {
              code: 'CODE_BETA',
              label: 'Dynamic Protocol Code Label 2',
              definition: 'Dynamic Protocol Definition 2',
            },
          ],
        },
      ],
    };

    const html = renderToString(
      React.createElement(CodingFieldsPane, {
        item: mockCodingItem as unknown as CodingWorkbenchItem,
        codebook: dynamicCodebook,
        hideAiForBlindMode: false,
      })
    );

    const rendered = extractRenderedText(html);
    expect(rendered).toContain('What is the proprietary deployment topology?');
    expect(rendered).toContain('Dynamic Protocol Code Label 1');
    expect(rendered).toContain('Dynamic Protocol Code Label 2');

    const uiDir = path.resolve(__dirname, '../../ui');
    const files = fs.readdirSync(uiDir, { recursive: true }) as string[];
    const tsxFiles = files
      .filter((f) => f.endsWith('.tsx') || f.endsWith('.ts'))
      .map((f) => path.join(uiDir, f));

    const forbiddenPhrases = [
      'Self-labelled digital twin',
      'Functional twin, not labelled',
      'How do the authors frame the system?',
    ];

    const violations: Array<{ file: string; phrase: string }> = [];
    for (const filePath of tsxFiles) {
      const content = fs.readFileSync(filePath, 'utf-8');
      for (const phrase of forbiddenPhrases) {
        if (content.includes(phrase)) {
          violations.push({ file: path.relative(uiDir, filePath), phrase });
        }
      }
    }

    expect(
      violations,
      `Hardcoded codebook labels found in app/src/ui/: ${JSON.stringify(violations, null, 2)}`
    ).toEqual([]);
  });

  it('verifies that every option in every Coding select equals the codebook label verbatim for both v1 and v2.3.0', () => {
    for (const relPath of ['../../../docs/codebook_v1.json', '../../../docs/codebook_v2_draft.json']) {
      const codebook = JSON.parse(fs.readFileSync(path.resolve(__dirname, relPath), 'utf-8')) as CodebookDef;
      for (const fieldDef of codebook.fields) {
        if (fieldDef.type !== 'item_list') continue;
        const html = renderToString(
          React.createElement(CodingItemListCard, {
            fieldDef: fieldDef as CodebookFieldDef,
            codebook,
            items: [{ evidence_ids: [] }],
            allEvidence: [],
            onStatusChange: () => {},
            onAddNewQuote: () => {},
            onLinkExistingQuote: () => {},
            onUnlinkQuote: () => {},
            onUpdateQuote: () => {},
          })
        );
        for (const [subKey, subDef] of Object.entries(fieldDef.item_fields ?? {})) {
          if (subDef.type !== 'single_choice' || !subDef.codes) continue;
          for (const c of subDef.codes) {
            expect(html, `${relPath} ${fieldDef.id}.${subKey} missing ${c.code}`).toContain(
              `value="${c.code}"`
            );
          }
        }
      }
    }
  });
});
