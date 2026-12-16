import { describe, expect, it } from 'vitest';
import {
  getStage1ReviewWorkbench,
  submitHumanStage1Decision,
  submitHumanStage3Decision,
} from '@/application/use-cases/review-use-cases';
import { createManualRecord } from '@/application/use-cases/manual-and-v1-import-use-cases';
import { createProject } from '@/application/use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '@/application/use-cases/protocol-use-cases';
import { getRecordSourceDetail } from '@/application/use-cases/review-source-use-cases';
import { mapSlimItem } from '@/infra/repositories/screening-review-mapping';
import { mergeCurrentItemWithSource } from '@/ui/screens/screening/reviewWorkbenchHelpers';
import { STAGE3_ITEM_KEYS } from '@/ui/screens/screening/useReviewDraftState';
import type { QaScoreString, Stage3ItemKey } from '@/domain/screening/types';
import type { RecordSourceDetailUiDto, ReviewQueueItemUiDto } from '@/ui/types';
import { createContainer } from '@/infra/container';

describe('M5.27 regression test for commit 34316f55: saved human QA scores and decision preselect on reopen', () => {
  it('mapSlimItem maps human_qa_total, human_qa_band, and human_qa_scores_json onto latestHumanDecision', () => {
    const slimRow: Record<string, unknown> = {
      record_id: 'rec-qa-1',
      project_id: 'proj-qa',
      primary_study_record_id: null,
      title: 'Edge Twin Quality Assessment Study',
      title_norm: 'edge twin quality assessment study',
      doi: '10.1000/qa.1',
      authors: 'Test Author',
      venue: 'IEEE',
      document_type: 'Article',
      year: 2026,
      sr_id: 'sr-1',
      model_decision: 'INCLUDE',
      model_primary_code: null,
      model_all_codes_json: '[]',
      model_needs_human: 0,
      needs_human_reasons_json: '[]',
      sr_created_at: '2026-11-12T10:00:00.000Z',
      hd_id: 'hd-stage3-1',
      human_decision: 'INCLUDE',
      human_primary_code: null,
      human_all_codes_json: '[]',
      human_rationale: 'Verified high quality study',
      human_protocol_version_id: 'pv-1',
      hd_created_at: '2026-11-12T10:05:00.000Z',
      human_qa_total: 6.5,
      human_qa_band: 'HIGH',
      human_qa_scores_json: JSON.stringify({
        QA1: 1,
        QA2: 0.5,
        QA3: 0,
        QA4: 1,
        QA5: 1,
        QA6: 1,
        QA7: 1,
        QA8: 1,
      }),
      effective_source: 'HUMAN',
      effective_decision: 'INCLUDE',
      effective_primary_code: null,
      effective_qa_total: 6.5,
      effective_qa_band: 'HIGH',
      effective_needs_human: 0,
      is_benchmark: 0,
      disagrees_v1: 0,
      disagrees_repeat: 0,
      fulltext_needs_check: 0,
    };

    const mapped = mapSlimItem(slimRow, 'STAGE_3');
    expect(mapped.status.latestHumanDecision).not.toBeNull();
    expect(mapped.status.latestHumanDecision?.decision).toBe('INCLUDE');
    expect(mapped.status.latestHumanDecision?.qaTotal).toBe(6.5);
    expect(mapped.status.latestHumanDecision?.qaBand).toBe('HIGH');
    expect(mapped.status.latestHumanDecision?.qaScoresJson).toBe(
      '{"QA1":1,"QA2":0.5,"QA3":0,"QA4":1,"QA5":1,"QA6":1,"QA7":1,"QA8":1}'
    );
  });

  it('preserves saved human QA scores and decision through getStage1ReviewWorkbench, getRecordSourceDetail, and mergeCurrentItemWithSource when reopening a record', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    const projRes = createProject(container, { name: 'QA Reopen Project', description: 'Test' });
    if (!projRes.ok) throw new Error('Failed to create project');
    const projectId = projRes.value.id;

    const seedRes = seedProtocolFromDocs(container, projectId);
    if (!seedRes.ok) throw new Error('Failed to seed protocol');
    const freezeRes = freezeProtocol(container, projectId, seedRes.value.id);
    if (!freezeRes.ok) throw new Error('Failed to freeze protocol');
    const protocolId = freezeRes.value.id;

    const recIds: string[] = [];
    for (const label of ['Alpha QA Study', 'Beta QA Study']) {
      const recRes = createManualRecord(container, projectId, {
        title: label,
        abstract: 'Abstract text for study.',
        year: '2026',
      });
      if (!recRes.ok || !recRes.value.recordId) throw new Error('Failed to create manual record');
      const recId = recRes.value.recordId;
      recIds.push(recId);

      submitHumanStage1Decision(container, projectId, {
        recordId: recId,
        stage: 'STAGE_1',
        decision: 'INCLUDE',
        exclusionCodes: [],
        rationale: 'Stage 1 pass',
        protocolVersionId: protocolId,
      });
      submitHumanStage1Decision(container, projectId, {
        recordId: recId,
        stage: 'STAGE_2',
        decision: 'INCLUDE',
        exclusionCodes: [],
        rationale: 'Stage 2 pass',
        protocolVersionId: protocolId,
      });
    }

    const recQaA = recIds[0]!;

    // Save human Stage 3 QA scores on recQaA
    const saveRes = submitHumanStage3Decision(container, projectId, {
      recordId: recQaA,
      qaScores: {
        QA1: 1.0,
        QA2: 0.5,
        QA3: 0.0,
        QA4: 1.0,
        QA5: 0.5,
        QA6: 1.0,
        QA7: 1.0,
        QA8: 0.5,
      },
      rationale: 'Human QA assessment saved',
      protocolVersionId: protocolId,
    });
    expect(saveRes.ok).toBe(true);

    // Reopen Stage 3 review queue (filter = HUMAN_REVIEWED)
    const wbRes = getStage1ReviewWorkbench(container, projectId, {
      stage: 'STAGE_3',
      filter: 'HUMAN_REVIEWED',
      protocolVersionId: protocolId,
    });
    expect(wbRes.ok).toBe(true);
    if (!wbRes.ok) return;

    const reopenedSlimItem = wbRes.value.items.find((it) => it.record.id === recQaA);
    expect(reopenedSlimItem).toBeDefined();
    expect(reopenedSlimItem?.status.latestHumanDecision?.qaScoresJson).toBeTruthy();
    expect(reopenedSlimItem?.status.latestHumanDecision?.qaTotal).toBe(5.5);
    expect(reopenedSlimItem?.status.latestHumanDecision?.qaBand).toBe('MODERATE');

    // Merge with getRecordSourceDetail (as useReviewWorkbench does on record selection)
    const sourceRes = getRecordSourceDetail(container, projectId, recQaA, {
      stage: 'STAGE_3',
      protocolVersionId: protocolId,
    });
    expect(sourceRes.ok).toBe(true);
    if (!sourceRes.ok) return;

    const mergedItem = mergeCurrentItemWithSource(
      reopenedSlimItem as unknown as ReviewQueueItemUiDto,
      sourceRes.value as unknown as RecordSourceDetailUiDto
    );
    expect(mergedItem?.status.latestHumanDecision?.qaScoresJson).toBeTruthy();

    // Parse qaScoresJson using the exact logic in useReviewDraftState
    const parsed = JSON.parse(mergedItem!.status.latestHumanDecision!.qaScoresJson!) as Record<string, number>;
    const draftQaScores: Partial<Record<Stage3ItemKey, QaScoreString>> = {};
    for (const k of STAGE3_ITEM_KEYS) {
      if (parsed[k] !== undefined && parsed[k] !== null) {
        draftQaScores[k] = Number(parsed[k]).toFixed(1) as QaScoreString;
      }
    }

    expect(draftQaScores).toEqual({
      QA1: '1.0',
      QA2: '0.5',
      QA3: '0.0',
      QA4: '1.0',
      QA5: '0.5',
      QA6: '1.0',
      QA7: '1.0',
      QA8: '0.5',
    });

    // Also verify Stage 1 human decision preselects INCLUDE when reopened
    const wbStage1Res = getStage1ReviewWorkbench(container, projectId, {
      stage: 'STAGE_1',
      filter: 'HUMAN_REVIEWED',
      protocolVersionId: protocolId,
    });
    expect(wbStage1Res.ok).toBe(true);
    if (wbStage1Res.ok) {
      const s1Item = wbStage1Res.value.items.find((it) => it.record.id === recQaA);
      expect(s1Item?.status.latestHumanDecision?.decision).toBe('INCLUDE');
    }
  });
});
