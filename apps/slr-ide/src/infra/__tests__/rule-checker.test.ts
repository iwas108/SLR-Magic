import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error scripts module import
import { validateRuleFrontmatter } from '../../../../../scripts/rule-checker.mjs';

describe('Rule frontmatter validator (.agents/rules/*.md)', () => {
  it('accepts a valid glob rule with string globs and description under 24 KB', () => {
    const validContent = `---
trigger: glob
globs: "app/drizzle/**,app/src/infra/db/**,app/src/infra/repositories/**"
description: "Database schema and migration safety rules"
---

# Rule title
Rule content goes here.
`;
    const res = validateRuleFrontmatter(validContent, 'valid-rule.md', 500);
    expect(res.valid).toBe(true);
    expect(res.errors).toEqual([]);
    expect(res.frontmatter).toEqual({
      trigger: 'glob',
      globs: 'app/drizzle/**,app/src/infra/db/**,app/src/infra/repositories/**',
      description: 'Database schema and migration safety rules',
    });
  });

  it('rejects a rule file with YAML list-globs syntax', () => {
    const listGlobsContent = `---
trigger: glob
globs:
  - "app/drizzle/**"
  - "app/src/infra/db/**"
description: "Database schema and migration safety rules"
---

# Rule title
`;
    const res = validateRuleFrontmatter(listGlobsContent, 'list-rule.md', 500);
    expect(res.valid).toBe(false);
    expect(res.errors.some((e: string) => e.includes('YAML list syntax is not allowed'))).toBe(true);
  });

  it('accepts valid rules for other supported triggers (always_on, model_decision, manual)', () => {
    const triggers = ['always_on', 'model_decision', 'manual'];
    for (const trigger of triggers) {
      const content = `---
trigger: ${trigger}
description: "Rule for ${trigger}"
---
Body text
`;
      const res = validateRuleFrontmatter(content, `${trigger}.md`, 200);
      expect(res.valid).toBe(true);
      expect(res.frontmatter?.trigger).toBe(trigger);
    }
  });

  it('rejects rules with missing frontmatter or invalid triggers', () => {
    const noFrontmatter = `# Title without frontmatter`;
    const resNoFm = validateRuleFrontmatter(noFrontmatter, 'no-fm.md', 100);
    expect(resNoFm.valid).toBe(false);
    expect(resNoFm.errors.some((e: string) => e.includes('Missing opening YAML frontmatter'))).toBe(true);

    const badTrigger = `---
trigger: custom_invalid
description: "Bad trigger"
---
`;
    const resBadTrig = validateRuleFrontmatter(badTrigger, 'bad-trig.md', 100);
    expect(resBadTrig.valid).toBe(false);
    expect(resBadTrig.errors.some((e: string) => e.includes('Invalid trigger'))).toBe(true);
  });

  it('rejects rules missing description or exceeding 24 KB size', () => {
    const noDesc = `---
trigger: manual
---
`;
    const resNoDesc = validateRuleFrontmatter(noDesc, 'no-desc.md', 100);
    expect(resNoDesc.valid).toBe(false);
    expect(resNoDesc.errors.some((e: string) => e.includes('Missing or empty \'description\''))).toBe(true);

    const largeSize = 25 * 1024; // 25 KB
    const validContent = `---
trigger: manual
description: "Too large"
---
`;
    const resLarge = validateRuleFrontmatter(validContent, 'large.md', largeSize);
    expect(resLarge.valid).toBe(false);
    expect(resLarge.errors.some((e: string) => e.includes('exceeds 24 KB limit'))).toBe(true);
  });

  it('validates all live .agents/rules/*.md files in the repository', () => {
    const repoRoot = path.resolve(__dirname, '../../../../../');
    const rulesDir = path.join(repoRoot, '.agents', 'rules');
    if (!fs.existsSync(rulesDir)) {
      return;
    }

    const files = fs.readdirSync(rulesDir).filter((f) => f.endsWith('.md'));

    for (const f of files) {
      const p = path.join(rulesDir, f);
      const content = fs.readFileSync(p, 'utf8');
      const stat = fs.statSync(p);
      const res = validateRuleFrontmatter(content, `.agents/rules/${f}`, stat.size);
      expect(res.valid).toBe(true);
      expect(res.errors).toEqual([]);
      expect(typeof res.frontmatter?.globs).toBe('string');
      expect(res.frontmatter?.globs.includes('\n')).toBe(false);
    }
  });
});
