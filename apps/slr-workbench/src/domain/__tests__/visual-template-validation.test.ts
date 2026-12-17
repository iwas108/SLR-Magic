import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { CodebookDef } from '@/domain/coding/validate';
import { truncateQuoteToWordLimit } from '@/domain/visual/quote-sanitizer';
import { parseAnatomyTemplateYaml } from '@/domain/visual/template-schema';
import {
  findDuplicateTemplateKeys,
  validateTemplateAgainstCodebook,
} from '@/domain/visual/template-validate';

function loadRepoFile(relPath: string): string {
  const direct = path.resolve(process.cwd(), relPath);
  const full = fs.existsSync(direct) ? direct : path.resolve(process.cwd(), '..', relPath);
  return fs.readFileSync(full, 'utf8');
}

describe('M5.52a visual template schema & codebook 2.3.0 validation', () => {
  const builtinYaml = loadRepoFile('templates/edge-dt-anatomy.v1.yaml');
  const codebook = JSON.parse(loadRepoFile('docs/codebook_v2_draft.json')) as CodebookDef & {
    derived_variables?: Array<{ id: string; rule: string }>;
  };

  it('parses and validates templates/edge-dt-anatomy.v1.yaml against codebook 2.3.0', () => {
    const parsed = parseAnatomyTemplateYaml(builtinYaml);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const report = validateTemplateAgainstCodebook(parsed.value, codebook);
    expect(report.ok).toBe(true);
    expect(report.errors).toEqual([]);
    expect(report.indirectlyUsedFields).toEqual(['physical_footprint']);
    expect(report.unusedFields).toEqual([
      'barriers',
      'control_paradigm',
      'optimisation',
      'resource_budget',
      'twin_label',
    ]);
    expect(report.warnings.length).toBe(1);
    expect(report.usedFields).toContain('domain');
    expect(report.usedFields).toContain('trial_duration');
  });

  it('rejects empty YAML, syntax errors, duplicate keys, non-object docs, and Zod errors', () => {
    expect(parseAnatomyTemplateYaml('   ').ok).toBe(false);
    expect(parseAnatomyTemplateYaml('template_id: [unclosed').ok).toBe(false);
    expect(parseAnatomyTemplateYaml('template_id: a\ntemplate_id: b').ok).toBe(false);
    expect(parseAnatomyTemplateYaml('- just\n- an\n- array').ok).toBe(false);
    expect(parseAnatomyTemplateYaml('template_id: INVALID_CAPS\n').ok).toBe(false);
    expect(parseAnatomyTemplateYaml('template_id: valid-id\n').ok).toBe(false);
  });

  it('rejects wrong codebook_id, wrong version, unknown fields/subfields/enums, and duplicate IDs', () => {
    const parsed = parseAnatomyTemplateYaml(builtinYaml);
    if (!parsed.ok) throw new Error(parsed.error);
    const base = parsed.value;

    // Wrong codebook_id & version
    const wrongCb = validateTemplateAgainstCodebook(
      { ...base, codebook: { name: 'other-cb', version: '2.0.0' } },
      codebook
    );
    expect(wrongCb.ok).toBe(false);
    expect(wrongCb.errors.some((e) => e.includes('codebook_id'))).toBe(true);
    expect(wrongCb.errors.some((e) => e.includes('version'))).toBe(true);

    // Unknown field, subfield, enum, derived fallback, clamp_ms, badge, duplicates
    const mutated = {
      ...base,
      asset: {
        ...base.asset,
        source: 'nonexistent_field',
        style_by: { BAD_STYLE_CODE: 'solid' as const },
        shape_by_multi: {
          ...base.asset.shape_by_multi,
          priority: ['MANUF', 'MANUF', 'BAD_DOM'],
          map: { BAD_DOM: 'box' },
        },
        attachments: [
          {
            when: { unknown_cond: true },
            dedupe_with_device_role: 'BAD_ROLE',
            node: { kind: 'device' as const, shape: 'rt_rack', label: 'HIL' },
          },
        ],
      },
      devices: {
        ...base.devices,
        key: 'bad_subkey',
        highlight: { role: 'BAD_ROLE', style: 'glow' },
        dim_roles: ['SENSING', 'SENSING'],
        outer_band_tiers: ['CLOUD', 'CLOUD', 'BAD_TIER'],
      },
      models: {
        ...base.models,
        source: 'bad_models_field',
      },
      vitals: {
        ...base.vitals,
        host: { role: 'TWIN_HOST', fallback: 'unknown_derived' },
        dimensions: ['LATENCY', 'LATENCY', 'BAD_DIM'],
        show_fields: ['bad_show_field'],
        pulse_from: { ...base.vitals.pulse_from, clamp_ms: [10, 5] as [number, number] },
      },
      badges: [
        { field: 'power_source', ghost_when: 'BAD_GHOST' },
        { field: 'power_source' },
        { field: 'not_a_known_badge_field' },
      ],
      ideal_body: { parts: ['asset', 'asset'] },
    };

    const rep = validateTemplateAgainstCodebook(mutated, codebook);
    expect(rep.ok).toBe(false);
    expect(rep.errors.some((e) => e.includes('nonexistent_field'))).toBe(true);
    expect(rep.errors.some((e) => e.includes('hardware_units.bad_subkey'))).toBe(true);
    expect(rep.errors.some((e) => e.includes('BAD_STYLE_CODE'))).toBe(true);
    expect(rep.errors.some((e) => e.includes('Duplicate asset.shape_by_multi.priority'))).toBe(true);
    expect(rep.errors.some((e) => e.includes('unknown_cond'))).toBe(true);
    expect(rep.errors.some((e) => e.includes('unknown_derived'))).toBe(true);
    expect(rep.errors.some((e) => e.includes('clamp_ms'))).toBe(true);
    expect(rep.errors.some((e) => e.includes('BAD_GHOST'))).toBe(true);
    expect(rep.errors.some((e) => e.includes('not_a_known_badge_field'))).toBe(true);
    expect(rep.errors.some((e) => e.includes('Duplicate ideal_body.parts'))).toBe(true);
  });

  it('validates without warnings when all fields are mapped and handles codebook without derived_variables', () => {
    const parsed = parseAnatomyTemplateYaml(builtinYaml);
    if (!parsed.ok) throw new Error(parsed.error);
    const minimalCodebook: CodebookDef = {
      fields: codebook.fields.filter((f) =>
        ['physical_twin_type', 'domain', 'hardware_units', 'models', 'topology', 'protocols', 'actuation', 'runtime_measurements', 'power_source', 'physical_footprint', 'data_model', 'test_setting', 'trial_duration'].includes(f.id)
      ),
    };
    const rep = validateTemplateAgainstCodebook(parsed.value, minimalCodebook);
    expect(rep.ok).toBe(true);
    expect(rep.warnings).toEqual([]);
  });

  it('detects duplicate (template_id, template_version) pairs across files', () => {
    const dups = findDuplicateTemplateKeys([
      { fileName: 'a.yaml', templateId: 't1', templateVersion: '1.0.0' },
      { fileName: 'b.yaml', templateId: 't1', templateVersion: '1.0.0' },
      { fileName: 'c.yaml', templateId: 't2', templateVersion: '1.0.0' },
    ]);
    expect(dups.has('t1@1.0.0')).toBe(true);
    expect(dups.has('t2@1.0.0')).toBe(false);
  });

  it('truncates quotes over 40 words with [truncated] and leaves <= 40 words untouched', () => {
    expect(truncateQuoteToWordLimit('   ')).toEqual({ text: '', truncated: false });
    const short = Array.from({ length: 40 }, (_, i) => `w${i + 1}`).join(' ');
    expect(truncateQuoteToWordLimit(short)).toEqual({ text: short, truncated: false });

    const long = Array.from({ length: 45 }, (_, i) => `w${i + 1}`).join(' ');
    const res = truncateQuoteToWordLimit(long);
    expect(res.truncated).toBe(true);
    expect(res.text.endsWith(' [truncated]')).toBe(true);
    expect(res.text.replace(' [truncated]', '').split(' ').length).toBe(40);
  });

  it('validates edge-dt-anatomy.v2.yaml with zero unused codebook fields', () => {
    const v2Yaml = loadRepoFile('templates/edge-dt-anatomy.v2.yaml');
    const parsed = parseAnatomyTemplateYaml(v2Yaml);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const rep = validateTemplateAgainstCodebook(parsed.value, codebook);
    expect(rep.ok).toBe(true);
    expect(rep.errors).toEqual([]);
    expect(rep.unusedFields).toEqual([]);
    expect(rep.warnings).toEqual([]);
  });
});
