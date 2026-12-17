import { normalizeDoi, normalizeTitle } from '@/domain/identification/normalizer';
import { computeTitleSimilarity } from '@/domain/identification/fuzzy-dedupe';

export interface MissingBenchmarkStudy {
  readonly key: string;
  readonly shortLabel: string;
  readonly authors: string;
  readonly firstAuthorSurname: string;
  readonly year: number;
  readonly title: string;
  readonly titleNorm: string;
  readonly doi: string;
  readonly doiNorm: string;
}

export const MISSING_BENCHMARK_STUDIES: readonly MissingBenchmarkStudy[] = [
  {
    key: 'chen-2025',
    shortLabel: 'Chen 2025',
    authors: 'Bin Chen',
    firstAuthorSurname: 'chen',
    year: 2025,
    title:
      'Cross-scale generative adversarial learning networks for intelligent hierarchical control of proton exchange membrane fuel cells systems',
    titleNorm:
      'crossscalegenerativeadversariallearningnetworksforintelligenthierarchicalcontrolofprotonexchangemembranefuelcellssystems',
    doi: '10.1016/j.icheatmasstransfer.2025.109878',
    doiNorm: '10.1016/j.icheatmasstransfer.2025.109878',
  },
  {
    key: 'puerto-santana-2022',
    shortLabel: 'Puerto-Santana 2022',
    authors: 'C. Puerto-Santana',
    firstAuthorSurname: 'puerto-santana',
    year: 2022,
    title: 'Asymmetric HMMs for Online Ball-Bearing Health Assessments',
    titleNorm: 'asymmetrichmmsforonlineballbearinghealthassessments',
    doi: '10.1109/JIOT.2022.3173064',
    doiNorm: '10.1109/jiot.2022.3173064',
  },
  {
    key: 'krayem-2026',
    shortLabel: 'Krayem 2026',
    authors: 'Hussein Krayem',
    firstAuthorSurname: 'krayem',
    year: 2025, // published online 2025, referenced as 2026
    title:
      'A digital twin solution for optimizing productivity and energy performance in hybrid ventilated office space',
    titleNorm:
      'adigitaltwinsolutionforoptimizingproductivityandenergyperformanceinhybridventilatedofficespace',
    doi: '10.1016/j.enconman.2025.120880',
    doiNorm: '10.1016/j.enconman.2025.120880',
  },
  {
    key: 'zhou-2024',
    shortLabel: 'Zhou 2024',
    authors: 'L. Zhou',
    firstAuthorSurname: 'zhou',
    year: 2024,
    title: 'A Federated Digital Twin Framework for UAVs-Based Mobile Scenarios',
    titleNorm: 'afederateddigitaltwinframeworkforuavsbasedmobilescenarios',
    doi: '10.1109/TMC.2023.3335386',
    doiNorm: '10.1109/tmc.2023.3335386',
  },
  {
    key: 'sharida-2023',
    shortLabel: 'Sharida 2023',
    authors: 'Sharida',
    firstAuthorSurname: 'sharida',
    year: 2023,
    title:
      'Digital-Twin-Based Diagnosis and Tolerant Control of T-Type Three-Level Rectifiers',
    titleNorm:
      'digitaltwinbaseddiagnosisandtolerantcontrolofttypethreelevelrectifiers',
    doi: '10.1109/OJIES.2023.3290169',
    doiNorm: '10.1109/ojies.2023.3290169',
  },
  {
    key: 'zhang-2026',
    shortLabel: 'Zhang 2026',
    authors: 'Yunhan Zhang',
    firstAuthorSurname: 'zhang',
    year: 2026,
    title:
      'Digital Twin-Based Endurance Prediction and Health Monitoring for Heterogeneous Mobile Manipulator',
    titleNorm:
      'digitaltwinbasedendurancepredictionandhealthmonitoringforheterogeneousmobilemanipulator',
    doi: '10.1007/s10846-026-02432-7',
    doiNorm: '10.1007/s10846-026-02432-7',
  },
] as const;

export function findMissingBenchmarkMatch(
  candidate: {
    readonly doi?: string | null;
    readonly title: string;
    readonly year?: number | null;
    readonly authors?: string | null;
  },
  benchmarks: readonly MissingBenchmarkStudy[] = MISSING_BENCHMARK_STUDIES
): MissingBenchmarkStudy | null {
  if (benchmarks.length === 0) return null;

  const normDoi = normalizeDoi(candidate.doi);
  if (normDoi) {
    for (const bench of benchmarks) {
      if (bench.doiNorm === normDoi) return bench;
    }
  }

  const normTitle = normalizeTitle(candidate.title);
  if (normTitle.length === 0) return null;

  for (const bench of benchmarks) {
    if (bench.titleNorm === normTitle) return bench;
  }

  // Fuzzy match fallback: title similarity >= 0.90
  for (const bench of benchmarks) {
    const minLen = Math.min(normTitle.length, bench.titleNorm.length);
    const maxLen = Math.max(normTitle.length, bench.titleNorm.length);
    if (minLen / maxLen < 0.9 * 0.85) continue;

    const sim = computeTitleSimilarity(normTitle, bench.titleNorm);
    if (sim >= 0.9) return bench;
  }

  return null;
}

export function findProjectBenchmarkMatch(
  candidate: {
    readonly doi?: string | null;
    readonly title: string;
    readonly year?: number | null;
    readonly authors?: string | null;
  },
  customBenchmarks: readonly MissingBenchmarkStudy[] = []
): MissingBenchmarkStudy | null {
  return findMissingBenchmarkMatch(candidate, customBenchmarks);
}
