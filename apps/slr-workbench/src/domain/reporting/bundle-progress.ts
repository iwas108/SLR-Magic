export type BundleOperationKind = 'zip' | 'manifest';

export type BundleProgressPhase =
  | 'STARTING'
  | 'BUILDING'
  | 'FINALIZING'
  | 'DONE'
  | 'CANCELLED'
  | 'ERROR';

export type BundleStepKey =
  | 'prisma_diagram'
  | 'search_dedup'
  | 'stage1_csv'
  | 'stage2_csv'
  | 'stage3_csv'
  | 'screening_long'
  | 'evidence_quotes'
  | 'rmn_validation'
  | 'coding_exports'
  | 'study_logs'
  | 'validation_agreements'
  | 'methods_protocol'
  | 'finalize_archive';

export interface BundleProgressStepDef {
  readonly key: BundleStepKey;
  readonly label: string;
  readonly weight: number;
}

export interface BundleProgressEvent {
  readonly phase: BundleProgressPhase;
  readonly stepIndex: number;
  readonly totalSteps: number;
  readonly percent: number;
  readonly stepLabel: string;
  readonly currentFile: string | null;
  readonly detail: string | null;
  readonly filesCompleted: number;
  readonly bytesCompressed: number;
  readonly error: string | null;
}

export interface BundleProgressSnapshot extends BundleProgressEvent {
  readonly jobId: string;
  readonly projectId: string;
  readonly kind: BundleOperationKind;
  readonly startedAtMs: number;
  readonly updatedAtMs: number;
}

export const ZIP_BUNDLE_STEPS: readonly BundleProgressStepDef[] = [
  { key: 'prisma_diagram', label: 'Rendering PRISMA 2020 diagram and counts', weight: 6 },
  { key: 'search_dedup', label: 'Exporting search and deduplication logs', weight: 3 },
  { key: 'stage1_csv', label: 'Streaming Stage 1 screening decisions', weight: 17 },
  { key: 'stage2_csv', label: 'Streaming Stage 2 full-text decisions', weight: 6 },
  { key: 'stage3_csv', label: 'Streaming Stage 3 quality appraisal', weight: 4 },
  { key: 'screening_long', label: 'Compiling combined screening table', weight: 19 },
  { key: 'evidence_quotes', label: 'Compiling full-text evidence quotes', weight: 24 },
  { key: 'rmn_validation', label: 'Compiling R/M/N synthesis and validation results', weight: 6 },
  { key: 'coding_exports', label: 'Exporting Stage 4 coding tables', weight: 5 },
  { key: 'study_logs', label: 'Exporting included studies, exclusions, and logs', weight: 3 },
  { key: 'validation_agreements', label: 'Collecting validation agreement tables', weight: 2 },
  { key: 'methods_protocol', label: 'Packing methods log and protocol files', weight: 3 },
  { key: 'finalize_archive', label: 'Writing README, SHA-256 manifest, and closing ZIP', weight: 2 },
];

export const MANIFEST_BUNDLE_STEPS: readonly BundleProgressStepDef[] = [
  { key: 'prisma_diagram', label: 'Rendering PRISMA 2020 diagram and counts', weight: 8 },
  { key: 'search_dedup', label: 'Exporting search and deduplication logs', weight: 4 },
  { key: 'screening_long', label: 'Compiling combined screening table', weight: 24 },
  { key: 'evidence_quotes', label: 'Compiling full-text evidence quotes', weight: 30 },
  { key: 'rmn_validation', label: 'Compiling R/M/N synthesis and validation results', weight: 8 },
  { key: 'coding_exports', label: 'Exporting Stage 4 coding tables', weight: 8 },
  { key: 'study_logs', label: 'Exporting included studies, exclusions, and logs', weight: 5 },
  { key: 'validation_agreements', label: 'Collecting validation agreement tables', weight: 3 },
  { key: 'methods_protocol', label: 'Packing methods log and protocol files', weight: 5 },
  { key: 'finalize_archive', label: 'Computing SHA-256 verification tree and manifest', weight: 5 },
];

export function getBundleProgressSteps(kind: BundleOperationKind): readonly BundleProgressStepDef[] {
  return kind === 'zip' ? ZIP_BUNDLE_STEPS : MANIFEST_BUNDLE_STEPS;
}

export function computeWeightedBundlePercent(
  steps: readonly BundleProgressStepDef[],
  stepIndexZeroBased: number,
  subFraction: number
): number {
  if (steps.length === 0) return 0;

  let totalWeight = 0;
  for (const step of steps) {
    totalWeight += step.weight;
  }
  if (totalWeight <= 0) return 0;
  if (stepIndexZeroBased >= steps.length) return 100;

  const idx = Math.max(0, Math.floor(stepIndexZeroBased));
  const frac = Number.isFinite(subFraction) ? Math.min(1, Math.max(0, subFraction)) : 0;

  let completedWeight = 0;
  for (let i = 0; i < idx; i += 1) {
    completedWeight += steps[i]!.weight;
  }
  const activeWeight = steps[idx]!.weight * frac;
  const raw = Math.round(((completedWeight + activeWeight) / totalWeight) * 100);
  return Math.min(99, Math.max(0, raw));
}

export function isBundleProgressActive(phase: BundleProgressPhase): boolean {
  return phase === 'STARTING' || phase === 'BUILDING' || phase === 'FINALIZING';
}

export function formatBundleElapsed(elapsedMs: number): string {
  const safeMs = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  const totalSeconds = Math.floor(safeMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function formatBundleBytes(bytes: number): string {
  const safeBytes = Number.isFinite(bytes) ? Math.max(0, bytes) : 0;
  if (safeBytes < 1024) return `${Math.round(safeBytes)} B`;
  if (safeBytes < 1024 * 1024) return `${(safeBytes / 1024).toFixed(1)} KB`;
  return `${(safeBytes / (1024 * 1024)).toFixed(2)} MB`;
}
