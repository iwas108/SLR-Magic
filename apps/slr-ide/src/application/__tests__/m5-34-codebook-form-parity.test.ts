import React from 'react';
import { renderToString } from 'react-dom/server';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { CodingFieldsPane } from '@/ui/screens/coding/CodingFieldsPane';
import type { CodingWorkbenchItem } from '@/ui/screens/coding/types';
import type { CodebookDef } from '@/domain/coding/validate';
import { extractRenderedText, mockItem } from './fixtures/rendered-labels-fixtures';

const codebook230 = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../../../docs/codebook_v2_draft.json'), 'utf8')
) as CodebookDef;

describe('M5.34 Form Fields Equal Codebook 2.3.0 Parity', () => {
  it('renders every item_list and measurement subfield and code option directly from codebook 2.3.0', () => {
    const item230: CodingWorkbenchItem = {
      record: mockItem.record as unknown as CodingWorkbenchItem['record'],
      hasFullText: true,
      fullTextSnippet: 'Sample text',
      codebook: codebook230,
      codingRecord: {
        id: 'cr-230',
        projectId: 'proj-1',
        recordId: mockItem.record.id,
        protocolVersionId: 'pv-141',
        coderType: 'HUMAN',
        coderId: 'researcher',
        codebookVersion: '2.3.0',
        codebookSha256: 'sha',
        promptTemplateId: 'stage4_system',
        promptHash: 'phash',
        llmAuditLogId: null,
        payload: {
          evidence: [{ id: 'E1', quote: 'STM32H743ZI runs twin', location: 'Sec 3' }],
          fields: {
            hardware_units: {
              status: 'CODED',
              items: [{ unit_id: 'H1', model_verbatim: 'STM32H743ZI', tier: 'MCU', role: 'TWIN_HOST', evidence_ids: ['E1'] }],
            },
            runtime_measurements: {
              status: 'CODED',
              items: [{ dimension: 'LATENCY', metric_type: 'LAT_STEP', device_ref: 'H1', evidence_ids: ['E1'] }],
            },
            resource_budget: { status: 'CODED', items: [{ resource: 'SRAM', limit_value: '256', unit: 'kB', evidence_ids: [] }] },
            physical_footprint: { status: 'CODED', items: [{ kind: 'SIZE', value: '10', unit: 'cm', device_ref: 'H1', location: 'Sec 3', evidence_ids: [] }] },
            models: { status: 'CODED', items: [{ name_verbatim: 'EKF', family: 'ESTIMATOR', function: 'STATE_ESTIMATION', role: 'DEPLOYED', host: 'EDGE', device_ref: 'H1', model_update: 'STATIC', accuracy_reporting: 'ON_TARGET', accuracy_metric_verbatim: 'RMSE 0.1', asset_nature: 'PHYSICAL', evidence_ids: [] }] },
            protocols: { status: 'CODED', items: [{ name_verbatim: 'MQTT', layer: 'APPLICATION', evidence_ids: [] }] },
            trial_duration: { status: 'CODED', value: '2', unit: 'h', single_run: false, location: 'Sec 4', evidence_ids: [] },
          },
        },
        validation: { status: 'VALID', flags: [], unverifiedQuotes: [] },
        derived: {
          status_LATENCY: 'N', status_MEMORY: 'N', status_ENERGY: 'N', status_THERMAL: 'N',
          status_NETWORK: 'N', status_COMPUTE_UTIL: 'N', status_SIZE_MASS: 'N',
          lowest_twin_tier: 'MCU', agri_label: 'Non-agricultural', hil_flag: false, footprint_status: 'SIZE_MASS',
        },
        status: 'VALID',
        supersededBy: null,
        createdAt: '2026-11-19T00:00:00Z',
      },
    };

    const html = renderToString(
      React.createElement(CodingFieldsPane, {
        item: item230,
        codebook: codebook230,
        hideAiForBlindMode: false,
      })
    );

    // 1. Every item_list and measurement field renders all item_fields keys
    for (const fieldDef of codebook230.fields) {
      if (fieldDef.type !== 'item_list' && fieldDef.type !== 'measurement') continue;
      for (const subKey of Object.keys(fieldDef.item_fields ?? {})) {
        expect(html, `Missing data-subfield="${subKey}" for ${fieldDef.id}`).toContain(`data-subfield="${subKey}"`);
      }
    }

    // 2. New 2.3.0 codes present; removed v1 codes absent
    expect(html).toContain('value="EMBEDDED_OBC"');
    expect(html).toContain('value="NON_TWIN_COMPUTE"');
    expect(html).toContain('value="DIAGNOSIS"');
    expect(html).toContain('value="PROGNOSIS"');
    expect(html).toContain('value="SUPPORTING"');
    expect(html).toContain('value="RT_SIM"');
    expect(html).toContain('PC / laptop / workstation / server (not edge hardware)');
    expect(html).not.toContain('value="SIZE_MASS"');
    expect(html).not.toContain('value="DIAGNOSIS_RUL"');

    // 3. device_ref dropdown includes H1 from hardware_units and deployed uses explicit Yes/No select
    expect(html).toContain('H1 — STM32H743ZI · Microcontroller');
    expect(html).toContain('aria-label="Deployed row 1"');
    expect(html).toContain('<option value="true">Yes</option><option value="false">No</option>');

    // 4. Live R/M/N strip renders 6 dimensions only (no SIZE_MASS)
    expect(html).toContain('data-dimension-status="LATENCY:');
    expect(html).toContain('data-dimension-status="COMPUTE_UTIL:');
    expect(html).not.toContain('data-dimension-status="SIZE_MASS:');

    // 5. Zero raw snake_case enum tokens in rendered visible text
    const text = extractRenderedText(html);
    const upperMatches = [...text.matchAll(/\b[A-Z][A-Z0-9]+_[A-Z0-9_]+\b/g)].map((m) => m[0]);
    const lowerMatches = [...text.matchAll(/\b[a-z]+_[a-z_]+\b/g)].map((m) => m[0]);
    expect([...upperMatches, ...lowerMatches]).toEqual([]);
  });
});
