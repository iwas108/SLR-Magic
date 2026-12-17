import type { CanonicalRecord } from '@/domain/identification/types';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import { computeEffectiveScreeningStatus } from '@/domain/screening/effective-status';
import type { HumanDecision, StageResult } from '@/domain/screening/types';
import type { FulltextUseCaseDeps } from './fulltext-dto';
import { resolveStageSourceVersion } from './protocol-lineage-use-cases';

export function listStage1IncludedCanonicalRecords(
  deps: Pick<FulltextUseCaseDeps, 'identification' | 'screening' | 'protocols'>,
  projectId: string,
  protocolVersionId?: string
): CanonicalRecord[] {
  const resolvedVersion = protocolVersionId
    ? deps.protocols.findById(projectId, protocolVersionId)
    : selectActiveProtocolVersion(deps.protocols.listByProject(projectId));
  if (!resolvedVersion) {
    return [];
  }
  const activePvId = resolvedVersion.id;
  const s1SourceId = resolveStageSourceVersion(
    deps.protocols,
    projectId,
    activePvId,
    'STAGE_1'
  ).sourceVersionId;
  const canonical = deps.identification
    .listRecords(projectId)
    .filter((r) => r.canonicalIntoId === null);
  const s1Results = deps.screening.listStageResults(projectId, 'STAGE_1', s1SourceId);
  const s1Human = deps.screening.listHumanDecisions(projectId, 'STAGE_1');

  const resultsByRecord = new Map<string, StageResult[]>();
  for (const r of s1Results) {
    const arr = resultsByRecord.get(r.recordId);
    if (arr) arr.push(r);
    else resultsByRecord.set(r.recordId, [r]);
  }
  const humanByRecord = new Map<string, HumanDecision[]>();
  for (const h of s1Human) {
    const arr = humanByRecord.get(h.recordId);
    if (arr) arr.push(h);
    else humanByRecord.set(h.recordId, [h]);
  }
  const EMPTY_RESULTS: readonly StageResult[] = [];
  const EMPTY_HUMAN: readonly HumanDecision[] = [];

  return canonical.filter((rec) => {
    const st = computeEffectiveScreeningStatus({
      recordId: rec.id,
      stageResults: resultsByRecord.get(rec.id) ?? EMPTY_RESULTS,
      humanDecisions: humanByRecord.get(rec.id) ?? EMPTY_HUMAN,
    });
    return st.effectiveDecision === 'INCLUDE';
  });
}
