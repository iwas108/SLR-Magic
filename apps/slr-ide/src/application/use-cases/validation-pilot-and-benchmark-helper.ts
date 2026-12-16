import type { CanonicalRecord, ReferenceDecision } from '@/domain/identification/types';
import type { HumanDecision, RunRecord, ScreeningDecision, StageResult } from '@/domain/screening/types';

export interface ProtocolVersionSummary {
  readonly id: string;
  readonly versionNumber: number;
  readonly semver: string;
  readonly frozenAt?: string | null;
  readonly createdAt: string;
}
import { MISSING_BENCHMARK_STUDIES, findMissingBenchmarkMatch } from '@/domain/snowballing/missing-benchmarks';
import { computeBenchmarkRecall } from '@/domain/validation/benchmark-recall';
import type {
  BenchmarkRecallReport,
  CitationChasingBenchmarkRecoveryItem,
  SampleRecord,
  Stage2PilotV1ComparisonSummary,
  Stage2RepilotSummary,
} from '@/domain/validation/types';
import type { ValidationUseCaseDeps } from './validation-dto';
import { buildV1ComparisonForStage } from './validation-sample-helper';
import { buildStage2RepilotSummary } from './validation-stage2-repilot-helper';
import type { DecisionSummaryMap } from './validation-workbench-helper';

export function buildBenchmarkRecallForWorkbench(params: {
  readonly deps: ValidationUseCaseDeps;
  readonly projectId: string;
  readonly records: readonly CanonicalRecord[];
  readonly allTags: ReadonlyArray<{ readonly recordId: string; readonly tag: string }>;
  readonly stage1EffectiveByRecordId: DecisionSummaryMap;
  readonly stage2EffectiveByRecordId: DecisionSummaryMap;
  readonly enableEdgeDtMissingBenchmarks?: boolean;
}): BenchmarkRecallReport {
  const benchmarkTagSet = new Set(params.allTags.filter((t) => t.tag === 'benchmark').map((t) => t.recordId));
  const ccTagSet = new Set(
    params.allTags.filter((t) => t.tag === 'citation_chasing_benchmark').map((t) => t.recordId)
  );
  const canonicalRecords = params.records.filter((r) => r.canonicalIntoId === null);
  const benchmarkRecords = canonicalRecords
    .filter((r) => benchmarkTagSet.has(r.id))
    .map((r) => ({
      id: r.id,
      title: r.title,
      isCitationChasing: ccTagSet.has(r.id),
      source: (ccTagSet.has(r.id) ? 'CITATION_CHASING' : 'DATABASE') as 'CITATION_CHASING' | 'DATABASE',
    }));

  const s1EffDecisions = new Map<string, ScreeningDecision>();
  const s2EffDecisions = new Map<string, ScreeningDecision>();
  for (const b of benchmarkRecords) {
    const s1 = params.stage1EffectiveByRecordId.get(b.id)?.decision;
    if (s1) s1EffDecisions.set(b.id, s1);
    const s2 = params.stage2EffectiveByRecordId.get(b.id)?.decision;
    if (s2) s2EffDecisions.set(b.id, s2);
  }

  const matchesByKey = new Map<string, CanonicalRecord[]>();
  if (params.enableEdgeDtMissingBenchmarks) {
    for (const rec of canonicalRecords) {
      const m = findMissingBenchmarkMatch(rec);
      if (!m) continue;
      const list = matchesByKey.get(m.key) ?? [];
      list.push(rec);
      matchesByKey.set(m.key, list);
    }
  }
  const matchedByStudy = params.enableEdgeDtMissingBenchmarks
    ? MISSING_BENCHMARK_STUDIES.map((study) => {
        const matches = matchesByKey.get(study.key) ?? [];
        const matched = matches.find((m) => ccTagSet.has(m.id)) ?? matches[0] ?? null;
        return { study, matched };
      })
    : [];

  const anyMatched = matchedByStudy.some((m) => m.matched !== null);
  const batchesById = anyMatched
    ? new Map(params.deps.identification.listBatches(params.projectId).map((b) => [b.id, b]))
    : new Map();
  const searchesById = anyMatched
    ? new Map(params.deps.identification.listSearches(params.projectId).map((s) => [s.id, s]))
    : new Map();

  const nonDatabaseRecoveryByStudy: CitationChasingBenchmarkRecoveryItem[] = matchedByStudy.map(({ study, matched }) => {
    if (!matched) {
      return {
        key: study.key, shortLabel: study.shortLabel, doi: study.doi, title: study.title,
        found: false, foundVia: null, recordId: null, stage1Decision: 'NOT_FOUND', stage2Decision: 'NOT_FOUND',
      };
    }
    let foundVia: CitationChasingBenchmarkRecoveryItem['foundVia'] = ccTagSet.has(matched.id) ? 'CITATION_CHASING' : null;
    if (!foundVia) {
      const sources = params.deps.identification.listRecordSourcesByRecordId(params.projectId, matched.id);
      for (const src of sources) {
        const searchId = batchesById.get(src.batchId)?.searchId;
        const search = searchId ? searchesById.get(searchId) : undefined;
        if (!search) continue;
        if (search.searchArm === 'BACKWARD_CITATION' || search.searchArm === 'FORWARD_CITATION' || search.sourceDb === 'Citation chasing') {
          foundVia = 'CITATION_CHASING';
          break;
        }
        if (search.searchArm === 'GS1' || search.searchArm === 'GS2') foundVia = 'GOOGLE_SCHOLAR';
        else if (search.prismaColumn === 'OTHER_METHODS' && !foundVia) foundVia = 'OTHER_METHODS';
      }
      if (!foundVia) foundVia = 'DATABASE';
    }
    return {
      key: study.key, shortLabel: study.shortLabel, doi: study.doi, title: study.title,
      found: true, foundVia, recordId: matched.id,
      stage1Decision: params.stage1EffectiveByRecordId.get(matched.id)?.decision ?? 'UNSCREENED',
      stage2Decision: params.stage2EffectiveByRecordId.get(matched.id)?.decision ?? 'UNSCREENED',
    };
  });

  return computeBenchmarkRecall({
    benchmarkRecords,
    stage1DecisionsByRecordId: s1EffDecisions,
    stage2DecisionsByRecordId: s2EffDecisions,
    nonDatabaseRecoveryByStudy,
  });
}

function dedupeAssessedResults(results: readonly StageResult[]): StageResult[] {
  const ordered = [...results].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const latest = new Map<string, StageResult>();
  for (const r of ordered) {
    if (r.outcomeStatus !== 'NOT_ASSESSED' && r.decision) latest.set(r.recordId, r);
  }
  return Array.from(latest.values());
}

export function buildStage2PilotAndRepilotReports(params: {
  readonly deps: ValidationUseCaseDeps;
  readonly projectId: string;
  readonly protocols: readonly ProtocolVersionSummary[];
  readonly runs: readonly RunRecord[];
  readonly samples: readonly SampleRecord[];
  readonly recordsById: ReadonlyMap<string, CanonicalRecord>;
  readonly referenceDecisions: readonly ReferenceDecision[];
  readonly stage2Human: readonly HumanDecision[];
  readonly stage2EffectiveByRecordId: DecisionSummaryMap;
}): {
  readonly stage2PilotV1Comparison: Stage2PilotV1ComparisonSummary | null;
  readonly stage2Repilot: Stage2RepilotSummary | null;
} {
  const pilotSample = params.samples.find((s) => s.sampleType === 'STAGE2_PILOT' && s.stage === 'STAGE_2') ?? null;
  if (!pilotSample) return { stage2PilotV1Comparison: null, stage2Repilot: null };

  const protocolsById = new Map(params.protocols.map((p) => [p.id, p]));
  const protocolVersionsById = new Map(params.protocols.map((p) => [p.id, p.semver]));
  const runsById = new Map(params.runs.map((r) => [r.id, r]));
  const listSummary = params.deps.screening.listStageResultsSummary ?? params.deps.screening.listStageResults;

  const candidateRuns = params.runs
    .filter(
      (r) =>
        r.stage === 'STAGE_2' &&
        r.runKind !== 'CONNECTION_TEST' &&
        r.runKind !== 'REPEAT_SAMPLE' &&
        (r.runKind === 'PILOT' || r.sampleId === pilotSample.id)
    )
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const completedRuns = candidateRuns.filter((r) => r.completedJobs > 0);
  const pilotRuns = completedRuns.length > 0 ? completedRuns : candidateRuns;

  const pilotMemberIds = new Set(params.deps.validation.listSampleMembers(params.projectId, pilotSample.id).map((m) => m.recordId));
  const firstRun = pilotRuns[0] ?? null;
  const sourceRun = firstRun?.sourceRunId ? runsById.get(firstRun.sourceRunId) : undefined;
  const initialPilotPvId = sourceRun?.stage === 'STAGE_2' ? sourceRun.protocolVersionId : (firstRun?.protocolVersionId ?? null);

  let initialDecisions: DecisionSummaryMap = new Map();
  if (initialPilotPvId) {
    const assessed = dedupeAssessedResults(listSummary.call(params.deps.screening, params.projectId, 'STAGE_2', initialPilotPvId));
    for (const r of assessed) {
      if (pilotMemberIds.has(r.recordId) && r.decision) {
        initialDecisions.set(r.recordId, { decision: r.decision, primaryCode: r.primaryCode });
      }
    }
    const latestHum = new Map<string, HumanDecision>();
    for (const h of [...params.stage2Human].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
      if (h.mode === 'STANDARD' && h.decision && h.protocolVersionId === initialPilotPvId && pilotMemberIds.has(h.recordId)) {
        latestHum.set(h.recordId, h);
      }
    }
    for (const [recId, h] of latestHum.entries()) {
      if (!initialDecisions.has(recId) && h.decision) {
        initialDecisions.set(recId, { decision: h.decision, primaryCode: h.primaryCode });
      }
    }
  }
  if (initialDecisions.size === 0) {
    initialDecisions = new Map(
      Array.from(params.stage2EffectiveByRecordId.entries()).filter(([recId]) => pilotMemberIds.has(recId))
    );
  }

  const initialPv = initialPilotPvId ? protocolsById.get(initialPilotPvId) : undefined;
  const stage2PilotV1Comparison: Stage2PilotV1ComparisonSummary = {
    sampleId: pilotSample.id,
    sampleSeed: pilotSample.seed,
    targetSize: pilotSample.targetSize,
    protocolVersion: initialPv?.semver ?? null,
    comparison: buildV1ComparisonForStage({
      stage: 'STAGE_2',
      referenceDecisions: params.referenceDecisions.filter((r) => pilotMemberIds.has(r.recordId)),
      recordsById: params.recordsById,
      v2DecisionsByRecordId: initialDecisions,
    }),
  };

  const rePilotCandidates = pilotRuns.filter((r) => {
    if (initialPilotPvId && r.protocolVersionId !== initialPilotPvId) {
      const rVer = protocolsById.get(r.protocolVersionId)?.versionNumber;
      const iVer = initialPv?.versionNumber;
      return typeof rVer === 'number' && typeof iVer === 'number' ? rVer >= iVer : true;
    }
    return Boolean(r.sourceRunId);
  });

  let stage2Repilot: Stage2RepilotSummary | null = null;
  for (let i = rePilotCandidates.length - 1; i >= 0; i--) {
    const run = rePilotCandidates[i]!;
    const deduped = dedupeAssessedResults(params.deps.screening.listStageResultsByRun(params.projectId, run.id));
    if (deduped.length === 0) continue;

    const rePv = protocolsById.get(run.protocolVersionId);
    stage2Repilot = buildStage2RepilotSummary({
      run,
      protocolSemver: rePv?.semver ?? run.protocolVersionId,
      deduped,
      stage2Human: params.stage2Human,
      recordsById: params.recordsById,
      protocolVersionsById,
    });
    break;
  }

  return { stage2PilotV1Comparison, stage2Repilot };
}
