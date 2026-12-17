import { extractStageCriteriaCodes } from '@/domain/screening/effective-status';
import { extractStage3ValidationSpec } from '@/domain/screening/stage3-validator';
import {
  formatStageDecisionRow,
  getCriterionKeysForStage,
  getStageDecisionsCsvHeaders,
} from './stage12-decisions-export-formatter';
import { escapeCsvCell } from './stage3-decisions-export-formatter';
import type { ReviewQueueFilter, ScreeningUseCaseDeps } from './screening-dto';
import { resolveStageSourceVersion } from './protocol-lineage-use-cases';

export {
  formatStageDecisionRow,
  getCriterionKeysForStage,
  getStageDecisionsCsvHeaders,
};

export const STAGE_DECISIONS_CSV_HEADERS: readonly string[] = getStageDecisionsCsvHeaders('STAGE_1');

export function createStageDecisionsExportStream(
  deps: ScreeningUseCaseDeps,
  projectId: string,
  stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3',
  protocolVersionId: string,
  options?: {
    readonly filter?: ReviewQueueFilter;
    readonly subFilter?: string;
    readonly query?: string;
    readonly batchSize?: number;
    readonly excludeLowQuality?: boolean;
  }
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const batchSize = options?.batchSize ?? 500;
  const protocol = deps.protocols.findById(projectId, protocolVersionId);
  const dynamicCriterionKeys: readonly string[] | undefined = stage === 'STAGE_3'
    ? (protocol ? extractStage3ValidationSpec(protocol.schemas.stage3).itemKeys : undefined)
    : extractStageCriteriaCodes(protocol?.criteria, stage)?.map((c) => c.replace(/-/g, ''));
  const headers = getStageDecisionsCsvHeaders(stage, dynamicCriterionKeys);
  const s1SourcePvId = resolveStageSourceVersion(deps.protocols, projectId, protocolVersionId, 'STAGE_1').sourceVersionId;
  const s2SourcePvId = resolveStageSourceVersion(deps.protocols, projectId, protocolVersionId, 'STAGE_2').sourceVersionId;
  const s3SourcePvId = resolveStageSourceVersion(deps.protocols, projectId, protocolVersionId, 'STAGE_3').sourceVersionId;
  let afterRecordId: string | undefined = undefined;
  let isFirstPull = true;

  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (isFirstPull) {
        isFirstPull = false;
        const headerText = '\uFEFF' + headers.map(escapeCsvCell).join(',') + '\r\n';
        controller.enqueue(encoder.encode(headerText));
      }

      const rows = deps.screening.queryStageDecisionsExportBatch(
        projectId,
        stage,
        protocolVersionId,
        {
          filter: options?.filter,
          subFilter: options?.subFilter,
          query: options?.query,
          afterRecordId,
          limit: batchSize,
          s1SourcePvId,
          s2SourcePvId,
          s3SourcePvId,
        }
      );

      if (rows.length === 0) {
        controller.close();
        return;
      }

      let chunkText = '';
      for (const row of rows) {
        if (options?.excludeLowQuality && stage === 'STAGE_3' && row.effective_qa_band === 'LOW') {
          continue;
        }
        chunkText += formatStageDecisionRow(row, stage, dynamicCriterionKeys);
      }
      controller.enqueue(encoder.encode(chunkText));

      if (rows.length < batchSize) {
        controller.close();
      } else {
        afterRecordId = String(rows[rows.length - 1]!.record_id);
      }
    },
  });
}
