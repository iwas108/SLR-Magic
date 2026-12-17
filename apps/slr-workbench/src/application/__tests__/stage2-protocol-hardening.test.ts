import { describe, expect, it } from 'vitest';
import { createContainer } from '../../infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { createProtocolFromStarterTemplate } from '../use-cases/custom-protocol-use-cases';
import { createDraftFromParent, updateProtocolDraft } from '../use-cases/protocol-use-cases';
import { freezeProtocol } from '../use-cases/protocol-freeze-use-cases';
import { renderQaRubricIntoStage3Prompt } from '@/domain/protocol/qa-rubric-policy';
import { renderPrismaPRegistrationMarkdown } from '@/domain/protocol/protocol-export';
import { computeProtocolComponentHashes } from '@/domain/protocol/protocol-version';

describe('Stage 2: Protocol Lifecycle, Dynamic Schemas, QA Prompt & Consistency Rules', () => {
  it('renderQaRubricIntoStage3Prompt preserves trailing # EVIDENCE and # OUTPUT sections', () => {
    const base = [
      '## Instructions',
      'Evaluate quality.',
      '',
      '**QA-1 Clear aims.** Score 1.0 if clear.',
      '',
      '# EVIDENCE',
      'Cite verbatim quotes.',
      '',
      '# OUTPUT',
      'Return strict JSON.',
    ].join('\n');

    const updated = renderQaRubricIntoStage3Prompt(base, [
      { code: 'QA-1', title: 'Clear aims', rubric: 'Updated rubric.' },
      { code: 'QA-2', title: 'Sample size', rubric: 'Check sample size.' },
    ]);

    expect(updated).toContain('**QA-1 Clear aims.** Updated rubric.');
    expect(updated).toContain('**QA-2 Sample size.** Check sample size.');
    expect(updated).toContain('# EVIDENCE\nCite verbatim quotes.');
    expect(updated).toContain('# OUTPUT\nReturn strict JSON.');
  });

  it('regenerates Stage 1-3 schemas on draft edits, preserves v1.1.0 parentVersionId, and hashes consistencyRules', async () => {
    const c = await createContainer({ dbPath: ':memory:' });
    try {
      const p = createProject(c, { name: 'Protocol Hardening' });
      expect(p.ok).toBe(true);
      if (!p.ok) return;

      const created = createProtocolFromStarterTemplate(c, p.value.id, { templateId: 'blank_generic' });
      expect(created.ok).toBe(true);
      if (!created.ok) return;

      const updated = updateProtocolDraft(c, p.value.id, created.value.id, {
        criteria: [
          ...created.value.criteria,
          { code: 'EC-99', stage: 'STAGE_2_FT', title: 'Custom criterion', excludeIf: 'Exclude custom' },
        ],
        consistencyRules: [
          { id: 'R1', description: 'Check consistency', expression: "study_type == 'RCT'", severity: 'WARNING' },
        ],
      });
      expect(updated.ok).toBe(true);
      if (!updated.ok) return;

      const s2Props = (updated.value.schemas.stage2 as { properties: { criteria: { required: string[] } } }).properties.criteria.required;
      expect(s2Props).toContain('EC99');
      expect(updated.value.consistencyRules).toHaveLength(1);

      const withoutRulesHash = computeProtocolComponentHashes({
        semver: updated.value.semver,
        criteria: updated.value.criteria,
        prompts: updated.value.prompts,
        schemas: updated.value.schemas,
        codebook: updated.value.codebook,
        qaThresholds: updated.value.qaThresholds,
      }).overallSha256;
      expect(updated.value.componentHashes.overallSha256).not.toBe(withoutRulesHash);

      const frozen = freezeProtocol(c, p.value.id, updated.value.id);
      expect(frozen.ok).toBe(true);
      if (!frozen.ok) return;

      const v101 = createDraftFromParent(c, p.value.id, frozen.value.id, {
        bumpKind: 'patch',
        changeNote: 'Patch amendment',
      });
      expect(v101.ok).toBe(true);
      if (!v101.ok) return;

      const reloaded = c.protocols.findById(p.value.id, v101.value.id);
      expect(reloaded?.semver).toBe('1.0.1');
      expect(reloaded?.parentVersionId).toBe(frozen.value.id);
      expect(reloaded?.consistencyRules).toHaveLength(1);

      const prismaP = renderPrismaPRegistrationMarkdown(reloaded!, {
        projectName: 'Protocol Hardening',
        reviewType: 'SYSTEMATIC_REVIEW',
        domainContext: 'general',
        researchQuestions: [{ id: 'RQ1', text: 'What is the effect?' }],
      });
      expect(prismaP).toContain('PRISMA-P Item 7');
      expect(prismaP).toContain('PRISMA-P Item 8');
      expect(prismaP).toContain('EC-99');
      expect(prismaP).toContain(reloaded!.contentSha256);
    } finally {
      c.close();
    }
  });
});
