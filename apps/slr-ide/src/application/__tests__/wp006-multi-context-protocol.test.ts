import { describe, expect, it } from 'vitest';
import { createContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { createCustomProtocol } from '../use-cases/custom-protocol-use-cases';
import { freezeProtocol, getProtocolVersion } from '../use-cases/protocol-use-cases';
import { evaluateCodingPayload } from '@/domain/coding/evaluate';
import type { CodebookDef } from '@/domain/coding/validate';

describe('WP-006 Multi-context custom protocol, generic DSL & Edge-DT decoupling', () => {
  it('creates, persists, freezes, and evaluates a biomedical protocol with zero Edge-DT hardcoding', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    try {
      const proj = createProject(container, {
        name: 'Clinical Sepsis SLR',
        domainContext: 'biomedical_clinical',
      });
      expect(proj.ok).toBe(true);
      if (!proj.ok) return;

      const created = createCustomProtocol(container, proj.value.id, {
        semver: '1.0.0',
        codebookId: 'clinical_sepsis_v1',
        unitOfAnalysis: 'Clinical diagnostic study',
        researchQuestions: [{ id: 'RQ1', question: 'What is PCT sensitivity?' }],
        codebookDefinition: {
          version: '2.0.0',
          fields: [
            {
              key: 'study_design',
              label: 'Study Design',
              description: 'Clinical study type',
              type: 'enum',
              required: true,
              enumValues: ['RCT', 'COHORT', 'NR'],
              requireQuoteGrounding: true,
            },
            {
              key: 'sample_size',
              label: 'Sample Size',
              description: 'Total enrolled patients',
              type: 'number_with_unit',
              unit: 'patients',
              required: true,
              requireQuoteGrounding: true,
            },
          ],
        },
        consistencyRules: [
          {
            id: 'RCT_MIN_N',
            description: 'RCT must report at least 50 patients',
            expression: "study_design == 'RCT' -> sample_size >= 50",
            severity: 'ERROR',
          },
        ],
        vizTemplateYaml: 'scene:\n  title: Clinical Sepsis 3D\n',
      });
      if (!created.ok) throw new Error(created.error);

      expect(created.value.consistencyRules).toHaveLength(1);
      expect(created.value.vizTemplateYaml).toContain('Clinical Sepsis 3D');

      const frozen = freezeProtocol(container, proj.value.id, created.value.id);
      expect(frozen.ok).toBe(true);

      const loaded = getProtocolVersion(container, proj.value.id, created.value.id);
      expect(loaded.ok).toBe(true);
      if (!loaded.ok) return;

      const evalRes = evaluateCodingPayload({
        payload: {
          evidence: [],
          fields: {
            study_design: { codes: ['RCT'], confidence: 'HIGH', needs_review: false },
            sample_size: { status: 'CODED', value: '25', unit: 'patients', confidence: 'HIGH', needs_review: false },
          },
        },
        codebook: loaded.value.codebook as unknown as CodebookDef,
        consistencyRules: loaded.value.consistencyRules,
        verifyQuotes: false,
      });

      expect(evalRes.derived.lowest_twin_tier).toBe('NA');
      expect(evalRes.validation.status).toBe('INVALID');
      expect(evalRes.validation.flags.some((f) => f.rule === 'PROTOCOL_RULE_RCT_MIN_N')).toBe(true);
    } finally {
      container.close();
    }
  });
});
