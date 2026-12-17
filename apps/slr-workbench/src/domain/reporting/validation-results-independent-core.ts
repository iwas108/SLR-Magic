import type { IndependentCoreCheckState, SamplePoolScope } from '../validation/types';

export interface MethodsLogIndependentCoreSampleAudit {
  readonly sampleId: string;
  readonly status: 'ACTIVE' | 'SUPERSEDED';
  readonly seed: string;
  readonly targetSize: number;
  readonly populationSize: number;
  readonly poolScope: SamplePoolScope | null;
  readonly poolFrozenAt: string | null;
  readonly populationSha256: string | null;
  readonly activeCount: number;
  readonly withdrawnCount: number;
  readonly pairedPapers: number;
  readonly blindLocked: boolean;
  readonly createdAt: string;
  readonly supersededAt: string | null;
  readonly supersededByDecision: string | null;
  readonly supersededReason: string | null;
}

export interface MethodsLogIndependentCoreAudit {
  readonly preDrawBlindLockActive: boolean;
  readonly preDrawBlindLockedCount: number;
  readonly activeSample: MethodsLogIndependentCoreSampleAudit | null;
  readonly supersededSamples: readonly MethodsLogIndependentCoreSampleAudit[];
}

export function appendIndependentCoreValidationRows(
  independentCoreCheck: IndependentCoreCheckState | null | undefined,
  addRow: (params: {
    readonly category: string;
    readonly metric: string;
    readonly cohort: string;
    readonly n: number | string;
    readonly k: number | string;
    readonly estimate: number | string;
    readonly lower: number | string;
    readonly upper: number | string;
    readonly ciType: string;
    readonly clopperPearsonUpper95?: number | string;
    readonly notes: string;
  }) => void
): void {
  if (!independentCoreCheck) return;

  const active = independentCoreCheck.sample;
  if (active) {
    const scope = active.poolScope ?? 'ALL_STAGE2_INCLUDES';
    const frozenAt = active.poolFrozenAt ?? independentCoreCheck.poolFrozenAt ?? '';
    const popHash = independentCoreCheck.populationSha256 ?? '';
    const cohort = `${active.seed} (${scope})`;

    if (independentCoreCheck.isBlindComplete === false) {
      addRow({
        category: 'Independent Core-Field Check',
        metric: 'Blind Lock Pending',
        cohort,
        n: independentCoreCheck.activeCount,
        k: 0,
        estimate: '',
        lower: '',
        upper: '',
        ciType: 'Blind Locked',
        notes: `SampleId: ${active.id}; PoolScope: ${scope}; PoolFrozenAt: ${frozenAt}; PopulationSha256: ${popHash}; awaiting all blind codings`,
      });
    } else if (independentCoreCheck.report?.metrics) {
      for (const m of independentCoreCheck.report.metrics) {
        addRow({
          category: 'Independent Core-Field Check',
          metric: m.metricLabel,
          cohort,
          n: m.n,
          k: m.disagreementsCount,
          estimate: m.agreementRate.toFixed(4),
          lower: '',
          upper: '',
          ciType: 'Observed agreement (not kappa)',
          notes: `MetricId: ${m.metricId}; PoolFrozenAt: ${frozenAt}; PopulationSha256: ${popHash}`,
        });
      }
    }
  }

  for (const sup of independentCoreCheck.supersededSamples ?? []) {
    const scope = sup.poolScope ?? 'ALL_STAGE2_INCLUDES';
    const decision = sup.supersededByDecision ?? 'archived';
    addRow({
      category: 'Independent Core-Field Check (Superseded Audit)',
      metric: `Superseded sample (${decision})`,
      cohort: `${sup.seed} (${scope})`,
      n: sup.pairedPapers,
      k: sup.withdrawnCount,
      estimate: '',
      lower: '',
      upper: '',
      ciType: 'Audit Trail (Excluded from D38)',
      notes: `SampleId: ${sup.id}; SupersededAt: ${sup.supersededAt}; Decision: ${decision}; Reason: ${sup.supersededReason ?? ''}; Active: ${sup.activeCount}; Withdrawn: ${sup.withdrawnCount}; FrozenPairs: ${sup.pairedPapers}`,
    });
  }
}
