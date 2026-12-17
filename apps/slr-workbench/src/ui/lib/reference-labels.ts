export function formatReferenceSourceLabel(sourceLabel?: string | null): string {
  if (!sourceLabel) return 'v1 reference';
  const norm = sourceLabel.trim().toLowerCase();
  if (norm === 'v1_ai' || norm.startsWith('v1')) {
    return 'v1 reference';
  }
  return `${sourceLabel} reference`;
}

export function formatReferenceDecisionChipLabel(ref: {
  readonly decision?: string | null;
  readonly exclusionCode?: string | null;
  readonly sourceLabel?: string | null;
  readonly disagrees?: boolean;
}): string {
  const prefix = formatReferenceSourceLabel(ref.sourceLabel);
  const dec = ref.decision ?? 'UNKNOWN';
  const code = ref.exclusionCode ? ` (${ref.exclusionCode})` : '';
  const disagree = ref.disagrees ? ' · DISAGREES' : '';
  return `${prefix}: ${dec}${code}${disagree}`;
}
