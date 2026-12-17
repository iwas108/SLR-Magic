import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { startStage1Run } from '../use-cases/run-use-cases';
import { executeStage1RunStep } from '../use-cases/run-executor-use-cases';
import { drawAuditSample } from '../use-cases/validation-use-cases';
import { computeEffectiveScreeningStatus } from '@/domain/screening/effective-status';
import { setupFrozenProtocol } from './m5-3-stage2-setup';

describe('M5.3.1 Stage 1 Cutoff Tests (A1)', () => {
  let tempDir: string;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m53-s1-cutoff-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
  });

  afterEach(() => {
    container?.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('4b. Stage 1 cutoff with status incomplete stores null decision and is absent from exclusion audit', async () => {
    const proj = createProject(container, { name: 'Stage 1 Cutoff Test' });
    expect(proj.ok).toBe(true);
    if (!proj.ok) return;
    const project = proj.value;
    const pvId = setupFrozenProtocol(container, project.id);

    const nowIso = container.clock.nowIso();
    const recId = 'rec-s1-cutoff-1';
    container.identification.insertSearch(project.id, {
      id: `search-${project.id}`, projectId: project.id, searchArm: 'S1', sourceDb: 'Other',
      prismaColumn: 'DATABASES', platformInterface: 'Web', searchDate: '2026-10-28',
      searchString: 'digital twins', filters: 'None', hitsReported: 1,
      notes: '', createdAt: nowIso,
    });
    container.identification.saveBatchAtomic(project.id, {
      batch: {
        id: `batch-${project.id}`, projectId: project.id, searchId: `search-${project.id}`,
        format: 'GENERIC_CSV', fileName: 'test.csv', fileSha256: 'sha-src',
        rowsInFile: 1, rowsInvalid: 0, rowsDupWithinFile: 0, rowsDupExisting: 0,
        rowsInserted: 1, automationRemovedCount: 0, automationRemovedReason: '',
        otherRemovedCount: 0, otherRemovedReason: '', isLegacy: false, notes: '',
        createdAt: nowIso,
      },
      sourceRows: [],
      newRecords: [{
        id: recId, projectId: project.id,
        title: 'Study S1 [SIMULATE_MAX_TOKENS] on Digital Twins',
        titleNorm: 'study s1 [simulate_max_tokens] on digital twins',
        authors: 'Author et al.', year: 2024, doi: '10.1000/s1.cutoff',
        doiNorm: '10.1000/s1.cutoff', venue: 'IEEE Trans', documentType: 'article',
        abstract: 'Abstract for cutoff study', authorKeywords: '', indexTerms: '',
        canonicalIntoId: null, dbRecordId: null, citationCount: null,
        createdAt: nowIso, updatedAt: nowIso,
      }],
      updatedRecords: [],
      recordSources: [],
    });

    const runRes = await startStage1Run(container, project.id, {
      protocolVersionId: pvId, stage: 'STAGE_1', runKind: 'PRODUCTION',
      targetScope: 'ALL_UNSCREENED', provider: 'MOCK', modelId: 'mock-model',
      thinkingLevel: 'HIGH', concurrency: 1, minDelayMs: 0, budgetCapUsd: 100,
    });
    expect(runRes.ok).toBe(true);
    if (!runRes.ok) return;

    const stepRes = await executeStage1RunStep(container, project.id, runRes.value.id, 1);
    expect(stepRes.ok).toBe(true);

    const sResults = container.screening.listStageResultsByRun(project.id, runRes.value.id);
    expect(sResults.length).toBe(1);
    expect(sResults[0]?.decision).toBeNull();
    expect(sResults[0]?.primaryCode).toBeNull();
    expect(sResults[0]?.allCodes).toEqual([]);
    expect((sResults[0]?.payload as { absent?: boolean })?.absent).toBe(true);
    expect(sResults[0]?.needsHuman).toBe(true);
    expect(sResults[0]?.needsHumanReasons).toEqual(['OUTPUT_TOKEN_CUTOFF']);

    // Stored raw response stays in llm_calls with status incomplete
    const calls = container.screening.listLlmCallsByRun(project.id, runRes.value.id);
    expect(calls.length).toBe(1);
    expect(calls[0]?.status).toBe('incomplete');

    // Run telemetry: absent from exclusion counts
    const telemetry = container.screening.getRunOutcomeCounts!(project.id, runRes.value.id);
    expect(telemetry.excludeCount).toBe(0);
    expect(telemetry.needsHumanCount).toBe(1);
    expect(telemetry.codeCounts).toEqual({});
    expect(telemetry.anyCodeCounts).toEqual({});

    // Exclusion audit population: absent from STAGE1_EXCLUSION_AUDIT
    const auditRes = drawAuditSample(container, {
      projectId: project.id, sampleType: 'STAGE1_EXCLUSION_AUDIT',
      targetSize: 10, seed: 's1-audit-cutoff',
    });
    expect(auditRes.ok).toBe(false);

    const effStatus = computeEffectiveScreeningStatus({
      recordId: recId, stageResults: sResults, humanDecisions: [],
    });
    expect(effStatus.needsHuman).toBe(true);
    expect(effStatus.effectiveDecision).toBeNull();

    // Export test proving stage-decisions-export handles decision: null cutoff records
    const { formatStageDecisionRow } = await import('../use-cases/stage-decisions-export-use-cases');
    const exportBatch = container.screening.queryStageDecisionsExportBatch(
      project.id, 'STAGE_1', pvId, { limit: 10 }
    );
    expect(exportBatch.length).toBe(1);
    const csvLine = formatStageDecisionRow(exportBatch[0]!, 'STAGE_1');
    expect(csvLine).toContain('OUTPUT_TOKEN_CUTOFF');
    const cells = csvLine.split(',');
    expect(cells[7]).toBe('NOT_ASSESSED'); // model_decision is NOT_ASSESSED for cutoff technical error
  });

  it('mapInteractionResponse handles unknown/missing statuses, cutoff reasons, and incomplete errors', async () => {
    const { mapInteractionResponse } = await import('@/infra/llm/gemini-interactions-provider');
    const dummyReq = {
      provider: 'GEMINI' as const,
      recordId: 'rec-test',
      attemptNumber: 1,
      stage: 'STAGE_1' as const,
      modelId: 'gemini-2.5-pro',
      thinkingLevel: 'LOW' as const,
      systemPrompt: 'sys',
      userPrompt: 'user',
      responseSchema: {},
      maxOutputTokens: 1000,
    };

    // 1a. status incomplete without token reason -> error INCOMPLETE_RESPONSE
    const resIncompleteNoToken = mapInteractionResponse(
      { status: 'incomplete', output_text: 'partial text' },
      dummyReq, { sanitizedRequestJson: '{}' }, null, 100
    );
    expect(resIncompleteNoToken.status).toBe('error');
    expect(resIncompleteNoToken.errorCode).toBe('INCOMPLETE_RESPONSE');
    expect(resIncompleteNoToken.retryable).toBe(true);

    // 1b. status incomplete with finish_reason MAX_TOKENS -> status incomplete (cutoff)
    const resIncompleteMax = mapInteractionResponse(
      { status: 'incomplete', finish_reason: 'MAX_TOKENS', output_text: 'partial text' },
      dummyReq, { sanitizedRequestJson: '{}' }, null, 100
    );
    expect(resIncompleteMax.status).toBe('incomplete');

    // 1c. status incomplete with output + thinking >= 99% maxOutputTokens -> status incomplete (cutoff)
    const resIncompleteTokens = mapInteractionResponse(
      {
        status: 'incomplete',
        usage: { total_input_tokens: 100, total_output_tokens: 800, total_thought_tokens: 195 },
        output_text: 'partial text',
      },
      dummyReq, { sanitizedRequestJson: '{}' }, null, 100
    );
    expect(resIncompleteTokens.status).toBe('incomplete');

    // 2. status completed but finish_reason MAX_TOKENS -> status incomplete (cutoff)
    const resMaxTokens = mapInteractionResponse(
      { status: 'completed', finish_reason: 'MAX_TOKENS', output_text: 'cut off' },
      dummyReq, { sanitizedRequestJson: '{}' }, null, 100
    );
    expect(resMaxTokens.status).toBe('incomplete');

    // 3. outputs[0].finish_reason MAX_OUTPUT_TOKENS
    const resOutputsMax = mapInteractionResponse(
      { status: 'completed', outputs: [{ finish_reason: 'MAX_OUTPUT_TOKENS' }] },
      dummyReq, { sanitizedRequestJson: '{}' }, null, 100
    );
    expect(resOutputsMax.status).toBe('incomplete');

    // 4. outputs[0].finish_reason length
    const resLength = mapInteractionResponse(
      { status: 'completed', outputs: [{ finish_reason: 'length' }] },
      dummyReq, { sanitizedRequestJson: '{}' }, null, 100
    );
    expect(resLength.status).toBe('incomplete');

    // 5. status completed without token limit
    const resCompleted = mapInteractionResponse(
      { status: 'completed', output_text: '{"decision": "INCLUDE"}' },
      dummyReq, { sanitizedRequestJson: '{}' }, null, 100
    );
    expect(resCompleted.status).toBe('completed');

    // 5b. status completed WITH high token usage (>=99%) but finish_reason STOP remains completed
    const resCompletedHighTokens = mapInteractionResponse(
      {
        status: 'completed',
        finish_reason: 'STOP',
        usage: { total_input_tokens: 100, total_output_tokens: 800, total_thought_tokens: 195 },
        output_text: '{"decision": "INCLUDE"}',
      },
      dummyReq, { sanitizedRequestJson: '{}' }, null, 100
    );
    expect(resCompletedHighTokens.status).toBe('completed');

    // 5c. isOutputTokenCutoff behaves correctly across statuses
    const { isOutputTokenCutoff } = await import('../use-cases/run-cutoff-helper');
    expect(isOutputTokenCutoff({ status: 'completed', outputTokens: 995, maxOutputTokens: 1000 })).toBe(false);
    expect(isOutputTokenCutoff({ status: 'completed', finishReason: 'MAX_TOKENS', outputTokens: 995, maxOutputTokens: 1000 })).toBe(true);
    expect(isOutputTokenCutoff({ status: 'incomplete', outputTokens: 995, maxOutputTokens: 1000 })).toBe(true);
    expect(isOutputTokenCutoff({ status: 'incomplete', outputTokens: 100, maxOutputTokens: 1000 })).toBe(false);
    expect(isOutputTokenCutoff({ status: 'error', outputTokens: 995, maxOutputTokens: 1000 })).toBe(false);

    // 6. status failed -> maps to error INTERACTION_FAILED
    const resFailed = mapInteractionResponse(
      { status: 'failed', output_text: '' },
      dummyReq, { sanitizedRequestJson: '{}' }, null, 100
    );
    expect(resFailed.status).toBe('error');
    expect(resFailed.errorCode).toBe('INTERACTION_FAILED');

    // 7. unknown status -> error UNEXPECTED_INTERACTION_STATUS with status in message
    const resUnknown = mapInteractionResponse(
      { status: 'in_progress', output_text: '' },
      dummyReq, { sanitizedRequestJson: '{}' }, null, 100
    );
    expect(resUnknown.status).toBe('error');
    expect(resUnknown.errorCode).toBe('UNEXPECTED_INTERACTION_STATUS');
    expect(resUnknown.retryable).toBe(true);
    expect(resUnknown.errorMessage).toContain('in_progress');

    // 8. missing status -> error UNEXPECTED_INTERACTION_STATUS with missing in message
    const resMissing = mapInteractionResponse(
      { output_text: '' },
      dummyReq, { sanitizedRequestJson: '{}' }, null, 100
    );
    expect(resMissing.status).toBe('error');
    expect(resMissing.errorCode).toBe('UNEXPECTED_INTERACTION_STATUS');
    expect(resMissing.retryable).toBe(true);
    expect(resMissing.errorMessage).toContain('missing');
  });

  it('drawStage2Pilot caps includes at exactly 42 when more than 42 reference includes have eligible PDF', async () => {
    const { setupRecordsWithFiles, setupStage2ReferenceDecisions } = await import('./m5-3-stage2-setup');
    const { drawStage2Pilot } = await import('../use-cases/stage2-pilot-helper');
    const projExtra = createProject(container, { name: 'Extra Includes Draw Test' });
    expect(projExtra.ok).toBe(true);
    if (!projExtra.ok) return;
    const recordsExtra = setupRecordsWithFiles(container, projExtra.value.id, 95);
    setupStage2ReferenceDecisions(container, projExtra.value.id, recordsExtra, 48); // 48 includes

    const drawRes = drawStage2Pilot(container, projExtra.value.id, { seed: 'extra-seed' });
    expect(drawRes.ok).toBe(true);
    if (drawRes.ok) {
      expect(drawRes.value.sample.targetSize).toBe(82);
      expect(drawRes.value.recordIds.length).toBe(82);
      const incStratum = drawRes.value.strata.find((s) => s.arm === 'INCLUDE');
      expect(incStratum?.selectedCount).toBe(42);
      expect(incStratum?.populationCount).toBe(48);
    }
  });
});
