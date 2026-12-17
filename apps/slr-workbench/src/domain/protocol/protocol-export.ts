import type { Codebook } from './codebook-types';
import {
  extractCodebookSupplementRows,
  renderCodebookPromptBlock,
  renderStage4SystemPrompt,
} from './codebook-renderer';
import {
  computeProtocolComponentHashes,
  type ProtocolVersion,
} from './protocol-version';

function escapeCsvCell(value: string): string {
  if (
    value.includes(',') ||
    value.includes('"') ||
    value.includes('\n') ||
    value.includes('\r')
  ) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function renderCodebookSupplementCsv(codebook: Codebook): string {
  const rows = extractCodebookSupplementRows(codebook);
  const header = [
    'field',
    'section',
    'rq',
    'type',
    'question',
    'code',
    'label',
    'definition',
    'decision_rules',
  ].join(',');
  const lines = rows.map((r) =>
    [
      r.field,
      r.section,
      r.rq,
      r.type,
      r.question,
      r.code,
      r.label,
      r.definition,
      r.decisionRules,
    ]
      .map(escapeCsvCell)
      .join(',')
  );
  return [header, ...lines].join('\n');
}

export function renderCodebookSupplementMarkdown(codebook: Codebook): string {
  const rows = extractCodebookSupplementRows(codebook);
  const escapeMd = (v: string) => v.replace(/\|/g, '\\|').replace(/\n/g, ' ');
  const lines = [
    `# Supplementary Codebook Table (${codebook.codebook_id} — v${codebook.version})`,
    '',
    '| Field | Section | RQ | Type | Question | Code | Label | Definition | Decision rules |',
    '|---|---|---|---|---|---|---|---|---|',
    ...rows.map(
      (r) =>
        `| ${escapeMd(r.field)} | ${escapeMd(r.section)} | ${escapeMd(r.rq)} | ${escapeMd(r.type)} | ${escapeMd(r.question)} | ${escapeMd(r.code)} | ${escapeMd(r.label)} | ${escapeMd(r.definition)} | ${escapeMd(r.decisionRules)} |`
    ),
  ];
  return lines.join('\n');
}

export function renderProtocolExportMarkdown(
  protocol: ProtocolVersion
): string {
  const hashes = computeProtocolComponentHashes({
    semver: protocol.semver,
    criteria: protocol.criteria,
    prompts: protocol.prompts,
    schemas: protocol.schemas,
    codebook: protocol.codebook,
    qaThresholds: protocol.qaThresholds,
    stageSettingsSnapshot: protocol.stageSettingsSnapshot,
    hashScheme: protocol.hashScheme,
  });
  const stage4Rendered = renderStage4SystemPrompt(
    protocol.prompts.stage4.systemPrompt,
    protocol.codebook
  );
  const lines = [
    `# Protocol Package — v${protocol.semver} (${protocol.status})`,
    '',
    `- **Protocol Version ID:** \`${protocol.id}\``,
    `- **Version Number:** ${protocol.versionNumber}`,
    `- **Status:** ${protocol.status}`,
    `- **Created At:** ${protocol.createdAt}`,
    `- **Frozen At:** ${protocol.frozenAt ?? 'Not frozen'}`,
    `- **Content SHA-256:** \`${protocol.contentSha256}\``,
    `- **Change Note:** ${protocol.changeNote || '—'}`,
    '',
    '## 1. Component SHA-256 Digests',
    '',
    '| Component | SHA-256 |',
    '|---|---|',
    `| Overall Protocol | \`${hashes.overallSha256}\` |`,
    `| Eligibility Criteria | \`${hashes.criteriaSha256}\` |`,
    `| Stage 4 Codebook JSON | \`${hashes.codebookSha256}\` |`,
    `| Stage 4 Rendered Codebook Block | \`${hashes.renderedCodebookSha256}\` |`,
    `| Stage 1 System Prompt | \`${hashes.stage1SystemSha256}\` |`,
    `| Stage 1 Schema | \`${hashes.stage1SchemaSha256}\` |`,
    `| Stage 2 System Prompt | \`${hashes.stage2SystemSha256}\` |`,
    `| Stage 2 Schema | \`${hashes.stage2SchemaSha256}\` |`,
    `| Stage 3 System Prompt | \`${hashes.stage3SystemSha256}\` |`,
    `| Stage 3 Schema | \`${hashes.stage3SchemaSha256}\` |`,
    `| Stage 4 System Prompt (Rendered) | \`${hashes.stage4SystemRenderedSha256}\` |`,
    `| Stage 4 Schema | \`${hashes.stage4SchemaSha256}\` |`,
    '',
    '## 2. Eligibility Criteria',
    '',
    '| Code | Stage | Title | Exclude if... |',
    '|---|---|---|---|',
    ...protocol.criteria.map(
      (c) => `| ${c.code} | ${c.stage} | ${c.title} | ${c.excludeIf} |`
    ),
    '',
    '## 3. Quality Appraisal Thresholds',
    '',
    `- **High quality band:** >= ${protocol.qaThresholds.highMin}`,
    `- **Moderate quality band:** >= ${protocol.qaThresholds.moderateMin}`,
    '',
    '## 4. Stage Prompts',
    '',
    '### Stage 1 (Title/Abstract Screening)',
    '```markdown',
    protocol.prompts.stage1.systemPrompt.trim(),
    '```',
    '',
    '### Stage 2 (Full-Text Eligibility)',
    '```markdown',
    protocol.prompts.stage2.systemPrompt.trim(),
    '```',
    '',
    '### Stage 3 (Quality Appraisal)',
    '```markdown',
    protocol.prompts.stage3.systemPrompt.trim(),
    '```',
    '',
    '### Stage 4 (Codebook Coding — Rendered System Prompt)',
    '```markdown',
    stage4Rendered.trim(),
    '```',
    '',
    '## 5. Rendered Codebook Block',
    '```markdown',
    renderCodebookPromptBlock(protocol.codebook).trim(),
    '```',
  ];
  return lines.join('\n');
}

export function renderPrismaPRegistrationMarkdown(
  protocol: ProtocolVersion,
  context?: {
    readonly projectName?: string;
    readonly reviewType?: string;
    readonly domainContext?: string;
    readonly researchQuestions?: ReadonlyArray<{ readonly id: string; readonly text: string }>;
  }
): string {
  const rqs = context?.researchQuestions ?? [];
  const rules = protocol.consistencyRules ?? [];
  const lines = [
    `# PRISMA-P Pre-Registration Protocol — ${context?.projectName ?? 'Review Project'} (v${protocol.semver})`,
    '',
    `- **Protocol Version ID:** \`${protocol.id}\` (${protocol.status})`,
    `- **Content SHA-256:** \`${protocol.contentSha256}\``,
    `- **Methodology:** ${context?.reviewType ?? 'SYSTEMATIC_REVIEW'} · **Domain:** ${context?.domainContext ?? 'general'}`,
    '',
    '## PRISMA-P Item 7: Objectives & Research Questions',
    ...(rqs.length > 0 ? rqs.map((rq) => `- **${rq.id}:** ${rq.text}`) : ['- Not specified in workflow config.']),
    '',
    '## PRISMA-P Item 8: Eligibility Criteria',
    '| Code | Stage | Criterion | Exclusion Rule |',
    '|---|---|---|---|',
    ...protocol.criteria.map((c) => `| ${c.code} | ${c.stage} | ${c.title} | ${c.excludeIf} |`),
    '',
    '## PRISMA-P Item 14: Risk of Bias / Quality Appraisal Thresholds',
    `- High quality >= ${protocol.qaThresholds.highMin} · Moderate quality >= ${protocol.qaThresholds.moderateMin}`,
    '',
    '## PRISMA-P Item 12: Data Extraction Codebook & Consistency Rules',
    `- **Codebook ID:** \`${protocol.codebook.codebook_id}\` · **Unit of analysis:** ${protocol.codebook.unit_of_analysis} · **Fields:** ${protocol.codebook.fields.length}`,
    `- **Consistency rules:** ${rules.length}`,
    ...(rules.length > 0 ? rules.map((r) => `  - \`${r.id}\`: \`${r.expression}\` (${r.description})`) : []),
  ];
  return lines.join('\n');
}
