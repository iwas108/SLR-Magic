import { parseDocument } from 'yaml';
import { z } from 'zod';
import { err, ok, type Result } from '@/domain/shared/result';

export const VISUAL_PRIMITIVES = [
  'node',
  'link',
  'ring',
  'socket',
  'badge',
  'label',
] as const;

export type VisualPrimitive = (typeof VISUAL_PRIMITIVES)[number];

export const STUDY_META_ALLOWLIST = [
  'qa_band',
  'companion_record_ids',
] as const;

export const KNOWN_DERIVED_VARS: ReadonlySet<string> = new Set([
  'lowest_edge_twin_tier',
  'off_edge_twin_host',
  'footprint_status',
  'agri_label',
  'core_triad_R',
  'edge_functions',
  'edge_model_families',
  'updated_on_edge',
  'accuracy_on_edge_level',
  'accuracy_off_target_after_optimisation',
  'hil_flag',
  'partial_emulation_flag',
]);

const nodeStyleEnum = z.enum(['solid', 'wireframe', 'split', 'scaled', 'ghost']);
const primitiveEnum = z.enum(VISUAL_PRIMITIVES);

const attachmentSchema = z.object({
  when: z.record(z.string().min(1), z.union([z.boolean(), z.string()])),
  dedupe_with_device_role: z.string().min(1).optional(),
  node: z.object({
    kind: z.enum(['asset', 'device', 'model', 'cloud', 'fog', 'person']),
    shape: z.string().min(1),
    label: z.string().min(1),
  }),
});

export const anatomyTemplateSchema = z.object({
  template_id: z.string().min(1).regex(/^[a-z0-9][a-z0-9_-]*$/),
  template_version: z.string().min(1),
  codebook: z.object({
    name: z.string().min(1),
    version: z.string().min(1),
  }),
  title: z.string().min(1),
  primitives: z.array(primitiveEnum).min(1),
  asset: z.object({
    source: z.string().min(1),
    style_by: z.record(z.string().min(1), nodeStyleEnum),
    shape_by_multi: z.object({
      source: z.string().min(1),
      priority: z.array(z.string().min(1)).min(1),
      fallback: z.string().min(1),
      map: z.record(z.string().min(1), z.string().min(1)),
    }),
    attachments: z.array(attachmentSchema).default([]),
  }),
  devices: z.object({
    source: z.string().min(1),
    key: z.string().min(1),
    label: z.string().min(1),
    shape_by: z.string().min(1),
    role_field: z.string().min(1),
    highlight: z.object({
      role: z.string().min(1),
      style: z.string().min(1),
    }),
    dim_roles: z.array(z.string().min(1)),
    outer_band_tiers: z.array(z.string().min(1)),
    ghost_on_nr: z.boolean().default(true),
    spec_field: z.string().min(1).optional(),
    cost_field: z.string().min(1).optional(),
  }),
  models: z.object({
    source: z.string().min(1),
    attach_to: z.string().min(1),
    glyph_by: z.string().min(1),
    label: z.string().min(1),
    sublabel: z.string().min(1),
    role_field: z.string().min(1),
    host_field: z.string().min(1).optional(),
    accuracy_field: z.string().min(1).optional(),
    accuracy_metric_field: z.string().min(1).optional(),
    asset_nature_field: z.string().min(1).optional(),
    omit_roles: z.array(z.string().min(1)).default([]),
    dim_roles: z.array(z.string().min(1)).default([]),
    unassigned_label: z.string().min(1).default('device not reported'),
    marker_when: z.object({
      model_update: z.string().min(1),
      marker: z.string().min(1),
    }),
    off_edge_update_code: z.string().min(1).optional(),
  }),
  links: z.object({
    topology_field: z.string().min(1),
    protocols_source: z.string().min(1),
    protocol_layer_field: z.string().min(1).optional(),
    actuation_field: z.string().min(1),
    control_paradigm_field: z.string().min(1).optional(),
    actuation_styles: z.record(z.string().min(1), z.string().min(1)),
  }),
  vitals: z.object({
    host: z.object({
      role: z.string().min(1),
      fallback: z.string().min(1),
    }),
    source: z.string().min(1),
    group_by: z.string().min(1),
    dimensions: z.array(z.string().min(1)).min(1),
    status_field: z.string().min(1),
    show_fields: z.array(z.string().min(1)).min(1),
    evidence_fields: z.object({
      quote: z.string().min(1),
      location: z.string().min(1),
    }),
    styles: z.object({
      R: z.string().min(1),
      M: z.string().min(1),
      N: z.string().min(1),
    }),
    pulse_from: z.object({
      metric_types: z.array(z.string().min(1)).min(1),
      status: z.literal('R'),
      scale: z.literal('log'),
      clamp_ms: z.tuple([z.number().positive(), z.number().positive()]),
    }),
    resource_budget_source: z.string().min(1).optional(),
  }),
  context: z.object({
    twin_label_field: z.string().min(1).optional(),
    optimisation_field: z.string().min(1).optional(),
    barriers_field: z.string().min(1).optional(),
    footprint_source: z.string().min(1).optional(),
    power_source_field: z.string().min(1).optional(),
    data_model_field: z.string().min(1).optional(),
    test_setting_field: z.string().min(1).optional(),
    trial_duration_field: z.string().min(1).optional(),
  }).optional(),
  badges: z.array(
    z.object({
      field: z.string().min(1),
      ghost_when: z.string().min(1).optional(),
      label: z.string().min(1).optional(),
    })
  ),
  ideal_body: z.object({
    parts: z.array(z.string().min(1)).min(1),
  }),
});

export type AnatomyTemplate = z.infer<typeof anatomyTemplateSchema>;

/**
 * Parses YAML text into an AnatomyTemplate, rejecting syntax errors and duplicate keys.
 */
export function parseAnatomyTemplateYaml(yamlText: string): Result<AnatomyTemplate> {
  if (!yamlText.trim()) {
    return err('VALIDATION_ERROR', 'Template YAML is empty.');
  }

  const doc = parseDocument(yamlText, { uniqueKeys: true });
  if (doc.errors.length > 0) {
    const first = doc.errors[0]!;
    return err('VALIDATION_ERROR', `YAML parse error: ${first.message}`);
  }

  const raw = doc.toJS() as unknown;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return err('VALIDATION_ERROR', 'Template YAML must evaluate to a mapping object.');
  }

  const parsed = anatomyTemplateSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    const loc = issue.path.join('.');
    return err('VALIDATION_ERROR', `Template schema error at '${loc}': ${issue.message}`);
  }

  return ok(parsed.data);
}
