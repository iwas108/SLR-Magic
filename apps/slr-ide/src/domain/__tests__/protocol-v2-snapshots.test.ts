import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import type { Codebook } from '../protocol/codebook-types';
import {
  generateStage4ResponseSchema,
  renderCodebookPromptBlock,
} from '../protocol/codebook-renderer';

const codebookV2Path = path.resolve(
  __dirname,
  '../../../docs/codebook_v2_draft.json'
);
const codebookV2: Codebook = JSON.parse(
  fs.readFileSync(codebookV2Path, 'utf8')
);

describe('protocol v2 snapshots and schema generation', () => {
  it('renders codebook v2 prompt block consistently', () => {
    const rendered = renderCodebookPromptBlock(codebookV2);
    expect(rendered).toContain('Unit of analysis:');
    expect(rendered).toContain('hardware_units');
    expect(rendered).toContain('physical_footprint');
    expect(rendered).toContain('runtime_measurements');
    expect(rendered).toMatchSnapshot();
  });

  it('generates Stage 4 JSON response schema for codebook v2', () => {
    const schema = generateStage4ResponseSchema(codebookV2);
    expect(schema).toBeDefined();
    expect(schema.type).toBe('object');
    expect(schema.properties).toHaveProperty('evidence');
    expect(schema.properties).toHaveProperty('fields');

    const fieldsProps = (
      schema.properties.fields as { properties: Record<string, unknown> }
    ).properties;

    // Check key v2 fields
    expect(fieldsProps).toHaveProperty('hardware_units');
    expect(fieldsProps).toHaveProperty('physical_footprint');
    expect(fieldsProps).toHaveProperty('runtime_measurements');

    // Check runtime_measurements item subfield schemas
    const rmField = fieldsProps.runtime_measurements as {
      properties: {
        items: {
          items: {
            properties: Record<string, { type: string; enum?: readonly string[] }>;
          };
        };
      };
    };
    const rmItemProps = rmField.properties.items.items.properties;
    expect(rmItemProps).toHaveProperty('metric_type');
    expect(rmItemProps.metric_type?.enum).toBeDefined();
    expect(rmItemProps.metric_type?.enum?.length).toBe(19);
    expect(rmItemProps).toHaveProperty('scope');
    expect(rmItemProps.scope?.enum).toEqual([
      'MODEL',
      'DEVICE',
      'EDGE_LOOP',
      'END_TO_END',
      'NR',
    ]);
    expect(rmItemProps).toHaveProperty('device_ref');

    // Check physical_footprint item subfields
    const pfField = fieldsProps.physical_footprint as {
      properties: {
        items: {
          items: {
            properties: Record<string, { type: string; enum?: readonly string[] }>;
          };
        };
      };
    };
    const pfItemProps = pfField.properties.items.items.properties;
    expect(pfItemProps).toHaveProperty('kind');
    expect(pfItemProps.kind?.enum).toEqual(['SIZE', 'MASS', 'ENCLOSURE']);
    expect(pfItemProps).toHaveProperty('value');
    expect(pfItemProps).toHaveProperty('unit');
    expect(pfItemProps).toHaveProperty('device_ref');

    expect(schema).toMatchSnapshot();
  });
});
