import type { ValidationUseCaseDeps } from './validation-dto';
import type { PilotSampleInfo } from './pilot-sample-use-cases';

export interface Stage34PilotProgressDto {
  readonly stage3: {
    readonly humanScoredCount: number;
    readonly aiRunCount: number;
    readonly total: number;
  };
  readonly stage4: {
    readonly humanScoredCount: number;
    readonly aiRunCount: number;
    readonly total: number;
  };
}

export function computeStage34PilotProgress(
  deps: ValidationUseCaseDeps,
  projectId: string,
  pilot: PilotSampleInfo | null
): Stage34PilotProgressDto | null {
  if (!pilot) return null;
  const pilotRecordSet = new Set(pilot.recordIds);
  const s3Humans = deps.screening.listHumanDecisions(projectId, 'STAGE_3');
  const s3HumanRecordIds = new Set(
    s3Humans
      .filter((h) => pilotRecordSet.has(h.recordId) && Boolean(h.qaScoresJson))
      .map((h) => h.recordId)
  );

  const s3Results = deps.screening.listAllStageResultsAcrossVersions(projectId, 'STAGE_3');
  const s3AiRecordIds = new Set(
    s3Results.filter((r) => pilotRecordSet.has(r.recordId)).map((r) => r.recordId)
  );

  const allCoding = deps.coding.listAll(projectId);
  const s4HumanRecordIds = new Set(
    allCoding
      .filter(
        (c) =>
          pilotRecordSet.has(c.recordId) &&
          c.coderType === 'HUMAN' &&
          c.supersededBy === null &&
          c.status !== 'INCOMPLETE'
      )
      .map((c) => c.recordId)
  );
  const s4AiRecordIds = new Set(
    allCoding
      .filter(
        (c) =>
          pilotRecordSet.has(c.recordId) &&
          c.coderType === 'AI' &&
          c.supersededBy === null
      )
      .map((c) => c.recordId)
  );

  return {
    stage3: {
      humanScoredCount: s3HumanRecordIds.size,
      aiRunCount: s3AiRecordIds.size,
      total: pilot.recordIds.length,
    },
    stage4: {
      humanScoredCount: s4HumanRecordIds.size,
      aiRunCount: s4AiRecordIds.size,
      total: pilot.recordIds.length,
    },
  };
}
