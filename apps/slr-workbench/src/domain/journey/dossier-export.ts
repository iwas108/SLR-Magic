import type { JourneyStageScreeningProof, RecordJourneyDetailDto } from './types';

function sanitizeDossierDetail(detail: RecordJourneyDetailDto): RecordJourneyDetailDto {
  if (detail.stage4.status !== 'WITHHELD_D38') return detail;
  return {
    ...detail,
    stage4: {
      status: 'WITHHELD_D38',
      primaryStudyRecordId: null,
      coderType: null,
      codebookVersion: null,
      codebookSha256: null,
      rCount: null,
      mCount: null,
      nCount: null,
      rmnDimensions: null,
      validationFlags: [],
      supersessionCount: 0,
      humanNote: null,
    },
    auditEvents: detail.auditEvents.map((ev) => ({ ...ev, payload: null })),
  };
}

/** Serializes a single-record provenance dossier to D38-safe JSON. */
export function serializeRecordDossierJson(detail: RecordJourneyDetailDto): string {
  return JSON.stringify(sanitizeDossierDetail(detail), null, 2);
}

function appendScreeningSection(
  lines: string[],
  heading: string,
  proof: JourneyStageScreeningProof | null
): void {
  lines.push(`## ${heading}`);
  if (!proof) {
    lines.push('Not reached.', '');
    return;
  }
  lines.push(
    `- **Decision:** ${proof.effectiveDecision} (${proof.actor})`,
    `- **Primary Reason:** ${proof.primaryReason ?? 'None'}`
  );
  if (proof.aiRun) {
    lines.push(
      `- **AI Run:** \`${proof.aiRun.runId}\` · v${proof.aiRun.protocolSemver} · ${proof.aiRun.modelId} (${proof.aiRun.thinkingLevel})`
    );
  }
  if (proof.humanDecision) {
    lines.push(
      `- **Human Decision:** ${proof.humanDecision.decision}${proof.humanDecision.rationale ? ` — ${proof.humanDecision.rationale}` : ''}`
    );
  }
  for (const c of proof.criteria) {
    lines.push(`- **${c.code}** [${c.status}]${c.reasoning ? `: ${c.reasoning}` : ''}`);
    for (const q of c.quotes) {
      if (q.text) lines.push(`  - "${q.text}" (${q.matchStatus}${q.page ? `, p.${q.page}` : ''})`);
    }
  }
  lines.push('');
}

/** Serializes a single-record provenance dossier to Markdown. */
export function serializeRecordDossierMarkdown(detail: RecordJourneyDetailDto): string {
  const safe = sanitizeDossierDetail(detail);
  const lines: string[] = [
    `# Record Provenance Dossier: ${safe.title}`,
    '',
    `- **Record ID:** \`${safe.recordId}\` (\`${safe.shortId}\`)`,
    `- **Authors:** ${safe.authors || 'Unknown'}`,
    `- **Year / Venue:** ${safe.year ?? 'n.d.'}${safe.venue ? ` · ${safe.venue}` : ''}`,
    `- **DOI:** ${safe.doi ?? 'None'}`,
    `- **PRISMA Arm:** ${safe.arm}${safe.isBenchmark ? ' · Benchmark' : ''}`,
    '',
    '## Stage 0–4 Status Summary',
    '| Stage | Status | Summary |',
    '| --- | --- | --- |',
    ...safe.steps.map((s) => `| ${s.stage} | ${s.status} | ${s.summary.replace(/\|/g, '\\|')} |`),
    '',
    '## Stage 0 — Raw Import & Snowball Lineage',
  ];

  if (safe.stage0Sources.length === 0) lines.push('- No raw import rows recorded.');
  for (const src of safe.stage0Sources) {
    lines.push(
      `- ${src.sourceDb} (${src.prismaColumn}) · \`${src.batchFileName}\` row #${src.rowIndex} · sha256:\`${src.batchFileSha256.slice(0, 12)}\` · ${src.status}`
    );
  }
  for (const sb of safe.snowballLinks) {
    lines.push(`- Snowball (${sb.direction}) from seed \`${sb.seedRecordId}\``);
  }
  for (const desc of safe.snowballDescendants ?? []) {
    lines.push(`- Snowball descendant (${desc.direction}): \`${desc.foundRecordId}\` — ${desc.foundTitle}`);
  }
  lines.push('');

  lines.push('## Deduplication & Study Lineage');
  if (safe.dedupe.canonicalTargetId) lines.push(`- Merged into canonical: \`${safe.dedupe.canonicalTargetId}\``);
  if (safe.dedupe.mergedChildren.length > 0) {
    lines.push(`- Absorbed duplicates: ${safe.dedupe.mergedChildren.map((c) => `\`${c.id}\``).join(', ')}`);
  }
  if (safe.dedupe.companionRecords.length > 0) {
    lines.push(`- Companion reports: ${safe.dedupe.companionRecords.map((c) => `\`${c.id}\``).join(', ')}`);
  }
  if (!safe.dedupe.canonicalTargetId && safe.dedupe.mergedChildren.length === 0 && safe.dedupe.companionRecords.length === 0) {
    lines.push('- Canonical standalone record.');
  }
  lines.push('');

  appendScreeningSection(lines, 'Stage 1 — Title & Abstract Screening', safe.stage1);
  lines.push('## Full-Text Retrieval');
  lines.push(`- **Status:** ${safe.retrieval.effectiveStatus}${safe.retrieval.notRetrievedReason ? ` (${safe.retrieval.notRetrievedReason})` : ''}`);
  for (const f of safe.retrieval.files) {
    lines.push(`- File \`${f.fileName}\` · sha256:\`${f.fileSha256.slice(0, 12)}\` · ${f.pageCount ?? '?'} pp. · ${f.matchedBy}`);
  }
  lines.push('');
  appendScreeningSection(lines, 'Stage 2 — Full-Text Eligibility', safe.stage2);

  lines.push('## Stage 3 — Quality Appraisal');
  if (!safe.stage3) {
    lines.push('Not reached.', '');
  } else {
    const scoreStr = safe.stage3.qaTotal !== null
      ? (safe.stage3.qaMaxTotal ? `${safe.stage3.qaTotal}/${safe.stage3.qaMaxTotal}` : `${safe.stage3.qaTotal}`)
      : '—';
    lines.push(`- **Status:** ${safe.stage3.status} · **Band:** ${safe.stage3.qaBand ?? '—'} (${scoreStr}) · **Actor:** ${safe.stage3.actor}`);
    for (const it of safe.stage3.items) {
      lines.push(`- **${it.code}:** ${it.score}${it.reasoning ? ` — ${it.reasoning}` : ''}`);
      if (it.quote) lines.push(`  - "${it.quote}"${it.page ? ` (p.${it.page})` : ''}`);
    }
    if (safe.stage3.humanRationale) lines.push(`- **Human Rationale:** ${safe.stage3.humanRationale}`);
    lines.push('');
  }

  lines.push('## Stage 4 — Structured Coding');
  if (safe.stage4.status === 'WITHHELD_D38') {
    lines.push('Independent Core Blind Lock (D38): Stage 4 coding fields are withheld.', '');
  } else if (safe.stage4.status === 'CODED') {
    lines.push(`- **Coder:** ${safe.stage4.coderType ?? 'Unknown'} · **Codebook:** v${safe.stage4.codebookVersion ?? '—'}`);
    if (safe.stage4.rmnDimensions) {
      lines.push(`- **R/M/N Summary:** R:${safe.stage4.rCount} M:${safe.stage4.mCount} N:${safe.stage4.nCount}`);
    }
    for (const f of safe.stage4.extractedFields ?? []) {
      lines.push(`- **${f.label}** (\`${f.key}\`): ${f.value}`);
      for (const q of f.quotes) lines.push(`  - "${q.text}" (${q.matchStatus}${q.page ? `, p.${q.page}` : ''})`);
    }
    if (safe.stage4.humanNote) lines.push(`- **Human Note:** ${safe.stage4.humanNote}`);
    lines.push('');
  } else {
    lines.push(`Status: ${safe.stage4.status}`, '');
  }

  if (safe.hitlProvenance && safe.hitlProvenance.length > 0) {
    lines.push('## HITL Provenance Signatures');
    for (const h of safe.hitlProvenance) {
      lines.push(`- Stage ${h.stage} · ${h.track} · ${h.provenanceBadge} · Reviewer \`${h.reviewerId}\` · ${h.decision} (${h.signedAt})`);
    }
    lines.push('');
  }

  if (safe.auditEvents.length > 0) {
    lines.push('## Audit Trail (Newest First)');
    for (const ev of safe.auditEvents) lines.push(`- \`${ev.createdAt}\` · ${ev.eventType}`);
    lines.push('');
  }
  return lines.join('\n');
}
