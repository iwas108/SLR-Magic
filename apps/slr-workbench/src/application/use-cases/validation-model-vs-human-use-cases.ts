import { err, ok, type Result } from '@/domain/shared/result';
import {
  computeModelVsHumanComparison,
  generateModelVsHumanCsv,
  type ModelVsHumanReport,
} from '@/domain/validation/model-vs-human';
import type { ValidationUseCaseDeps } from './validation-dto';

export function getModelVsHumanReport(
  deps: ValidationUseCaseDeps,
  projectId: string,
  runId: string
): Result<ModelVsHumanReport> {
  if (!deps.projects.findById(projectId)) {
    return err('NOT_FOUND', `Project '${projectId}' was not found.`);
  }

  const run = deps.screening.findRunById(projectId, runId);
  if (!run) {
    return err(
      'NOT_FOUND',
      `Run '${runId}' was not found in project '${projectId}'.`
    );
  }

  const stageResults = deps.screening.listStageResultsByRun(projectId, runId);
  const stage = run.stage === 'STAGE_4' ? undefined : run.stage;
  const humanDecisions = deps.screening.listHumanDecisions(projectId, stage);
  const records = deps.identification.listRecords(projectId);
  const recordsById = new Map(records.map((r) => [r.id, r]));

  const protocols = deps.protocols.listByProject(projectId);
  const protocolVersionsById = new Map(protocols.map((p) => [p.id, p.semver]));

  const report = computeModelVsHumanComparison({
    runId,
    stage: run.stage,
    stageResults,
    humanDecisions,
    recordsById,
    protocolVersionsById,
  });

  return ok(report);
}

export { generateModelVsHumanCsv };
