function extractSection(markdown: string, headingRegex: RegExp, stopRegex: RegExp): string {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const startIdx = lines.findIndex((l) => headingRegex.test(l));
  if (startIdx < 0) return '';
  const collected: string[] = [];
  for (let i = startIdx; i < lines.length; i += 1) {
    if (i > startIdx && stopRegex.test(lines[i]!)) break;
    collected.push(lines[i]!);
  }
  return collected.join('\n').trim();
}

function extractDecisionIds(content: string): string[] {
  const matches = content.match(/\bD\d+[a-z]?\b/g) ?? [];
  const unique = Array.from(new Set(matches));
  return unique.sort((a, b) => {
    const na = Number.parseInt(a.slice(1), 10);
    const nb = Number.parseInt(b.slice(1), 10);
    if (na !== nb) return na - nb;
    return a.localeCompare(b);
  });
}

/**
 * Compiles the full methodological decisions log from the three repository source documents.
 * The decision range in the heading is derived dynamically from the compiled content.
 */
export function compileDecisionsLogMarkdown(sources: {
  readonly readmeMd: string;
  readonly d11d12Md: string;
  readonly codebookV2DecisionsMd: string;
}): string {
  const d1ToD10 = extractSection(
    sources.readmeMd,
    /^##\s+3\.\s+Decisions/,
    /^##\s+4\./
  );
  const d11ToD12 = sources.d11d12Md.replace(/\r\n/g, '\n').trim();
  const d13Plus = extractSection(
    sources.codebookV2DecisionsMd,
    /^##\s+Decisions/,
    /^##\s+Still open:/
  );

  const body = [
    d1ToD10 || '_D1–D10 section unavailable._',
    '',
    d11ToD12 || '_D11–D12 section unavailable._',
    '',
    d13Plus || '_D13+ section unavailable._',
  ]
    .join('\n')
    .trim();

  const ids = extractDecisionIds([d1ToD10, d11ToD12, d13Plus].join('\n'));
  const rangeLabel = ids.length > 0 ? `${ids[0]}–${ids[ids.length - 1]}` : 'None';

  return [
    `# Methodological Decisions Log (${rangeLabel})`,
    '',
    `Compiled from \`docs/prompts_v2/README.md\` (§3), \`docs/DECISIONS_D11_D12.md\`, and \`docs/CODEBOOK_V2_DECISIONS.md\` (${ids.length} decision identifiers detected).`,
    '',
    body,
    '',
  ].join('\n');
}
