import fs from 'node:fs';
import path from 'node:path';

export interface ExpectedDecisionsRange {
  readonly ids: readonly string[];
  readonly firstId: string;
  readonly lastId: string;
  readonly rangeLabel: string;
  readonly heading: string;
}

function resolveDocsDir(): string {
  const cwd = process.cwd();
  const direct = path.resolve(cwd, 'docs');
  return fs.existsSync(direct) ? direct : path.resolve(cwd, '..', 'docs');
}

function extractSectionLines(
  markdown: string,
  headingRegex: RegExp,
  stopRegex: RegExp
): string[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const startIdx = lines.findIndex((line) => headingRegex.test(line));
  if (startIdx < 0) return [];
  const collected: string[] = [];
  for (let i = startIdx; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    if (i > startIdx && stopRegex.test(line)) break;
    collected.push(line);
  }
  return collected;
}

function compareDecisionIds(a: string, b: string): number {
  const na = Number.parseInt(a.slice(1), 10);
  const nb = Number.parseInt(b.slice(1), 10);
  if (na !== nb) return na - nb;
  return a.localeCompare(b);
}

/**
 * Independently derives the expected decision ID range from the three repository
 * decisions documents (`docs/prompts_v2/README.md` §3, `docs/DECISIONS_D11_D12.md`,
 * and `docs/CODEBOOK_V2_DECISIONS.md`) so tests do not hardcode a fixed upper bound.
 */
export function readExpectedDecisionsRangeFromDocs(): ExpectedDecisionsRange {
  const docsDir = resolveDocsDir();
  const readme = fs.readFileSync(path.join(docsDir, 'prompts_v2', 'README.md'), 'utf8');
  const d11d12 = fs.readFileSync(path.join(docsDir, 'DECISIONS_D11_D12.md'), 'utf8');
  const codebookV2 = fs.readFileSync(path.join(docsDir, 'CODEBOOK_V2_DECISIONS.md'), 'utf8');

  const ids = new Set<string>();
  const readmeSection = extractSectionLines(readme, /^##\s+3\.\s+Decisions/, /^##\s+4\./);
  for (const line of readmeSection) {
    const match = line.match(/^-\s+\*\*(D\d+[a-z]?)\b/);
    if (match?.[1]) ids.add(match[1]);
  }

  const tableDocs = [
    d11d12.replace(/\r\n/g, '\n').split('\n'),
    extractSectionLines(codebookV2, /^##\s+Decisions/, /^##\s+Still open:/),
  ];
  for (const lines of tableDocs) {
    for (const line of lines) {
      const match = line.match(/^\|\s*(D\d+[a-z]?)\s*\|/);
      if (match?.[1]) ids.add(match[1]);
    }
  }

  const sorted = Array.from(ids).sort(compareDecisionIds);
  const firstId = sorted[0];
  const lastId = sorted[sorted.length - 1];
  if (!firstId || !lastId) {
    throw new Error(`No decision identifiers found under ${docsDir}`);
  }
  const rangeLabel = `${firstId}–${lastId}`;
  return {
    ids: sorted,
    firstId,
    lastId,
    rangeLabel,
    heading: `# Methodological Decisions Log (${rangeLabel})`,
  };
}
