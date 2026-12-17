function esc(val) {
  const s = String(val ?? '');
  return `"${s.replace(/"/g, '""')}"`;
}

export function buildConsensusIrrCsv(workspace, resolutions = {}) {
  const rIds = workspace.reviewerIds || [];
  const header = [
    'paper_id',
    'title',
    'status',
    ...rIds.map((r) => `decision_${r}`),
    'consensus_decision',
    'consensus_rationale',
    'field_discrepancies',
  ];
  const lines = [
    `# Project: ${workspace.projectId}, Stage: ${workspace.stage}, Agreement: ${(workspace.percentAgreement * 100).toFixed(1)}%, CohensKappa: ${workspace.cohensKappa ?? 'n/a'}, FleissKappa: ${workspace.fleissKappa ?? 'n/a'}, KrippendorffAlpha: ${workspace.krippendorffAlpha ?? 'n/a'}`,
    header.map(esc).join(','),
  ];

  for (const row of workspace.rows || []) {
    const res = resolutions[row.paperId] || row.initialResolution || {};
    const entryMap = new Map((row.reviewerEntries || []).map((e) => [e.reviewerId, e.decision || '']));
    lines.push([
      row.paperId,
      row.title,
      row.status,
      ...rIds.map((r) => entryMap.get(r) || ''),
      res.decision || '',
      res.rationale || '',
      (row.fieldDiscrepancies || []).join('; '),
    ].map(esc).join(','));
  }

  return lines.join('\n') + '\n';
}
