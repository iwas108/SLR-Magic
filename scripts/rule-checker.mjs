/**
 * Strict parser and validator for .agents/rules/*.md frontmatter.
 * Ensures Antigravity rule compatibility (no YAML lists, valid trigger, description, < 24 KB).
 */

export const VALID_TRIGGERS = Object.freeze([
  'always_on',
  'model_decision',
  'glob',
  'manual',
]);

export const MAX_RULE_FILE_BYTES = 24 * 1024; // 24 KB

export function validateRuleFrontmatter(content, filePath = 'rule.md', fileSizeBytes = 0) {
  const errors = [];

  if (fileSizeBytes >= MAX_RULE_FILE_BYTES) {
    errors.push(`[RULE-FILE-SIZE] ${filePath}: File size ${fileSizeBytes} bytes exceeds 24 KB limit`);
  }

  const trimmed = content.trimStart();
  if (!trimmed.startsWith('---')) {
    errors.push(`[RULE-FRONTMATTER] ${filePath}: Missing opening YAML frontmatter '---'`);
    return { valid: false, errors, frontmatter: null };
  }

  const afterFirst = trimmed.slice(3);
  const closingIdx = afterFirst.indexOf('\n---');
  if (closingIdx === -1) {
    errors.push(`[RULE-FRONTMATTER] ${filePath}: Missing closing YAML frontmatter '---'`);
    return { valid: false, errors, frontmatter: null };
  }

  const rawFrontmatter = afterFirst.slice(0, closingIdx).trim();
  const lines = rawFrontmatter.split('\n');

  const listLine = lines.find((line) => /^\s*-\s+/.test(line));
  if (listLine) {
    errors.push(`[RULE-LIST-SYNTAX] ${filePath}: YAML list syntax is not allowed in rule frontmatter: '${listLine.trim()}'`);
  }

  const parsed = {};
  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) {
      if (!/^\s*-\s+/.test(rawLine)) {
        errors.push(`[RULE-FRONTMATTER] ${filePath}: Invalid frontmatter line (expected key: value): '${line}'`);
      }
      continue;
    }

    const key = line.slice(0, colonIdx).trim();
    let val = line.slice(colonIdx + 1).trim();

    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }

    parsed[key] = val;
  }

  if (!parsed.trigger) {
    errors.push(`[RULE-TRIGGER] ${filePath}: Missing 'trigger' in frontmatter`);
  } else if (!VALID_TRIGGERS.includes(parsed.trigger)) {
    errors.push(`[RULE-TRIGGER] ${filePath}: Invalid trigger '${parsed.trigger}': must be one of ${VALID_TRIGGERS.join(', ')}`);
  }

  if (!parsed.description || parsed.description.trim().length === 0) {
    errors.push(`[RULE-DESCRIPTION] ${filePath}: Missing or empty 'description' in frontmatter`);
  }

  if (parsed.trigger === 'glob') {
    if (!parsed.globs || parsed.globs.trim().length === 0) {
      errors.push(`[RULE-GLOBS] ${filePath}: Rule with trigger 'glob' must have a non-empty 'globs' string`);
    } else if (parsed.globs.startsWith('[') || parsed.globs.endsWith(']')) {
      errors.push(`[RULE-GLOBS] ${filePath}: 'globs' must be a single string (comma-separated if multiple), not a list: '${parsed.globs}'`);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    frontmatter: errors.length === 0 ? parsed : null,
  };
}
