import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { validateCodingPayload, type CodebookDef } from '@/domain/coding/validate';
import { generateStage4ResponseSchema } from '@/domain/protocol/codebook-renderer';
import type { Codebook } from '@/domain/protocol/codebook-types';
import { buildMockStage4Payload } from '@/test-support/llm/mock-stage4-builder';
import { TWENTY_PAGE_PDF_DATA } from '@/test-support/demo/dev-demo-pdf-data';

describe('Stage 4 Mock Quotes Verbatim Verification (Checkpoint C.3 Point 8)', () => {
  const fullTextWithPages = TWENTY_PAGE_PDF_DATA.map(
    (p) => `[Page ${p.pageNum}]\n${p.section}\n\n${p.paragraphs.join('\n\n')}`
  ).join('\n\n');

  const payload = buildMockStage4Payload(`Title: Edge Digital Twin\n\nFull text:\n${fullTextWithPages}`);

  it('verifies every quote in evidence exists verbatim on its cited page', () => {
    expect(payload.evidence.length).toBeGreaterThanOrEqual(10);

    for (const ev of payload.evidence) {
      const match = ev.location.match(/Page\s+(\d+)/i);
      expect(match, `Evidence location ${ev.location} should contain Page number`).toBeTruthy();
      const pageNum = parseInt(match![1]!, 10);
      const pageData = TWENTY_PAGE_PDF_DATA.find((p) => p.pageNum === pageNum);
      expect(pageData, `Page ${pageNum} should exist in TWENTY_PAGE_PDF_DATA`).toBeDefined();

      const pageText = pageData!.paragraphs.join(' ');
      const quoteFound = pageText.includes(ev.quote);
      expect(
        quoteFound,
        `Evidence quote "${ev.quote}" cited as ${ev.location} must exist verbatim on Page ${pageNum}`
      ).toBe(true);
    }
  });

  it('verifies resource_budget field evidence_ids is the exact union of its rows evidence_ids', () => {
    const budget = payload.fields.resource_budget as unknown as {
      evidence_ids: string[];
      items: Array<{ evidence_ids: string[]; location: string; evidence_text: string }>;
    };
    expect(budget).toBeDefined();
    expect(budget.items.length).toBe(2);

    const rowIds = Array.from(new Set(budget.items.flatMap((it) => it.evidence_ids))).sort();
    const fieldIds = [...budget.evidence_ids].sort();
    expect(fieldIds).toEqual(rowIds);
  });

  it('verifies item rows cite the correct pages and contain verbatim evidence quotes', () => {
    const runtime = payload.fields.runtime_measurements as unknown as {
      items: Array<{ location: string; evidence_text: string }>;
    };
    for (const row of runtime.items) {
      const match = row.location.match(/Page\s+(\d+)/i);
      expect(match).toBeTruthy();
      const pageNum = parseInt(match![1]!, 10);
      const pageData = TWENTY_PAGE_PDF_DATA.find((p) => p.pageNum === pageNum);
      expect(pageData!.paragraphs.join(' ')).toContain(row.evidence_text);
    }

    const budget = payload.fields.resource_budget as unknown as {
      items: Array<{ location: string; evidence_text: string }>;
    };
    for (const row of budget.items) {
      const match = row.location.match(/Page\s+(\d+)/i);
      expect(match).toBeTruthy();
      const pageNum = parseInt(match![1]!, 10);
      const pageData = TWENTY_PAGE_PDF_DATA.find((p) => p.pageNum === pageNum);
      expect(pageData!.paragraphs.join(' ')).toContain(row.evidence_text);
    }
  });

  it('verifies each budget and runtime row quote contains its value (Carry-over Fix 3)', () => {
    const runtime = payload.fields.runtime_measurements as unknown as {
      items: Array<{ value: string; evidence_text: string }>;
    };
    for (const row of runtime.items) {
      expect(row.evidence_text).toContain(row.value);
    }

    const budget = payload.fields.resource_budget as unknown as {
      items: Array<{ limit_value: string; evidence_text: string }>;
    };
    for (const row of budget.items) {
      expect(row.evidence_text).toContain(row.limit_value);
    }
  });

  it('emits valid v2 fields (physical_footprint and v2 model fields) when given a v2 response schema', () => {
    const cbV2Path = path.resolve(__dirname, '../../../docs/codebook_v2_draft.json');
    const codebookV2 = JSON.parse(fs.readFileSync(cbV2Path, 'utf8')) as Codebook;
    const schemaV2 = generateStage4ResponseSchema(codebookV2);
    const v2Payload = buildMockStage4Payload(`Title: Edge Digital Twin\n\nFull text:\n${fullTextWithPages}`, schemaV2);

    expect(v2Payload.fields).toHaveProperty('physical_footprint');
    expect(v2Payload.fields).not.toHaveProperty('enclosure');
    const modelsEntry = v2Payload.fields.models as { items: Array<Record<string, unknown>> };
    expect(modelsEntry.items[0]?.function).toBe('STATE_ESTIMATION');
    expect(modelsEntry.items[0]?.device_ref).toBe('H1');
    expect(modelsEntry.items[0]?.model_update).toBe('STATIC');

    const { validation } = validateCodingPayload({
      payload: v2Payload,
      codebook: codebookV2 as unknown as CodebookDef,
      fullText: fullTextWithPages,
    });
    expect(validation.status).toBe('VALID');
    expect(validation.flags.filter((f) => f.severity === 'ERROR')).toEqual([]);
  });
});
