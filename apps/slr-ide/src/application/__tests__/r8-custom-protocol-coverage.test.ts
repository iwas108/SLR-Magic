import { describe, expect, it } from 'vitest';
import { createContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { createCustomProtocol } from '../use-cases/custom-protocol-use-cases';
import { toProtocolDefinition } from '../use-cases/archive-v2-mappers';
import { freezeProtocol } from '../use-cases/protocol-use-cases';

describe('R8 Custom Protocol & Archive V2 Mapper Coverage', () => {
  it('defaults omitted criteria to domain-neutral generic criteria and maps boolean/numeric/string codebook fields', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    try {
      const proj = createProject(container, {
        name: 'Universal Clinical Study',
        domainContext: 'clinical_medicine',
      });
      expect(proj.ok).toBe(true);
      if (!proj.ok) return;

      const createdDefault = createCustomProtocol(container, proj.value.id, {
        semver: '1.0.0',
        codebookId: 'clinical_cb_v1',
        unitOfAnalysis: 'Clinical study',
        codebookDefinition: {
          version: '2.0.0',
          fields: [
            {
              key: 'is_rct',
              label: 'Randomized',
              description: 'Whether randomized',
              type: 'boolean',
              required: false,
              requireQuoteGrounding: false,
            },
            {
              key: 'sample_n',
              label: 'Sample N',
              description: 'Enrolled patients',
              type: 'number_with_unit',
              required: true,
              requireQuoteGrounding: true,
            },
            {
              key: 'summary',
              label: 'Summary',
              description: 'Key finding summary',
              type: 'string',
              required: false,
              requireQuoteGrounding: false,
            },
          ],
        },
      });

      expect(createdDefault.ok).toBe(true);
      if (!createdDefault.ok) return;

      const criteriaText = JSON.stringify(createdDefault.value.criteria).toLowerCase();
      expect(criteriaText).not.toContain('twin');
      expect(createdDefault.value.criteria.map((c) => c.code)).toEqual(['EC-1', 'EC-2', 'EC-3']);

      const frozen = freezeProtocol(container, proj.value.id, createdDefault.value.id);
      expect(frozen.ok).toBe(true);

      const pvEntity = container.protocols.listByProject(proj.value.id).find((v) => v.id === createdDefault.value.id) ?? null;
      expect(pvEntity).not.toBeNull();
      if (!pvEntity) return;

      const mapped = toProtocolDefinition(
        {
          ...pvEntity,
          prompts: {
            ...pvEntity.prompts,
            stage3: {
              ...pvEntity.prompts.stage3,
              systemPrompt: '**QA-1 Bias.** High or Low.',
            },
          },
        },
        'clinical_medicine',
        [{ id: 'RQ1', question: 'Primary question?' }]
      );
      expect(mapped.status).toBe('FROZEN');
      expect(mapped.qaRubric?.length).toBeGreaterThan(0);

      const proj2 = createProject(container, {
        name: 'Custom Criteria Study',
        domainContext: 'clinical_medicine',
      });
      expect(proj2.ok).toBe(true);
      if (!proj2.ok) return;

      const createdCustom = createCustomProtocol(container, proj2.value.id, {
        semver: '1.1.0',
        codebookId: 'clinical_cb_v2',
        unitOfAnalysis: 'Clinical trial',
        criteria: [
          { code: 'IC-1', stage: 'STAGE_1_TA', title: 'Adult cohort', excludeIf: 'Pediatric cohort only.' },
          { code: 'EC-1', stage: 'STAGE_2_FT', title: 'No HbA1c', excludeIf: 'Missing HbA1c outcome.' },
        ],
        qaItems: [
          { code: 'QA-1', title: 'Allocation', rubric: 'High/Low', options: ['High', 'Low'] },
        ],
        codebookDefinition: {
          version: '2.0.0',
          fields: [
            {
              key: 'design',
              label: 'Design',
              description: 'Study design',
              type: 'enum',
              required: true,
              enumValues: ['RCT', 'COHORT'],
              requireQuoteGrounding: true,
            },
          ],
        },
      });
      expect(createdCustom.ok).toBe(true);
    } finally {
      container.close();
    }
  });
});
