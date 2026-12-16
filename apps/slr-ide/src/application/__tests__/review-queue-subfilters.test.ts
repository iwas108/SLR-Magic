import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { seedProtocolFromDocs } from '@/application/use-cases/protocol-use-cases';
import { getStage1ReviewWorkbench } from '@/application/use-cases/review-use-cases';
import type { CanonicalRecord } from '@/domain/identification/types';
import { DEFAULT_ELIGIBILITY_CRITERIA, type EligibilityCriterion } from '@/domain/protocol/protocol-version';
import type { ExclusionCode, NeedsHumanReason, RunRecord, Stage1Payload, Stage2Payload } from '@/domain/screening/types';
import { buildExcludeSubFilterOptions, buildNeedsHumanSubFilterOptions } from '@/ui/lib/review-queue-subfilters';
import { ReviewQueueSubFilters } from '@/ui/screens/screening/ReviewQueueSubFilters';
import type { ProtocolVersionUiDto } from '@/ui/types';
import { extractRenderedText, mockProtocol } from './fixtures/rendered-labels-fixtures';

function insertResult(
  container: AppContainer,
  projectId: string,
  runId: string,
  recordId: string,
  callId: string,
  stage: 'STAGE_1' | 'STAGE_2',
  decision: 'INCLUDE' | 'EXCLUDE',
  allCodes: readonly ExclusionCode[],
  needsHuman: boolean,
  needsHumanReasons: readonly NeedsHumanReason[],
  createdAt: string
): void {
  const primaryCode: ExclusionCode = decision === 'EXCLUDE' ? (allCodes[0] ?? 'NONE') : 'NONE';
  const s1Crit = (code: ExclusionCode) => ({ reasoning: 'r', status: allCodes.includes(code) ? 'VIOLATED' as const : 'NOT_VIOLATED' as const, quote: '' });
  const s2Crit = (code: ExclusionCode) => ({ reasoning: 'r', status: allCodes.includes(code) ? 'VIOLATED' as const : 'NOT_VIOLATED' as const, quotes: [], needs_human: false });
  const payload: Stage1Payload | Stage2Payload = stage === 'STAGE_1'
    ? { criteria: { EC1: s1Crit('EC-1'), EC2: s1Crit('EC-2'), EC3: s1Crit('EC-3') }, twin_label: 'DT_SELF', abstract_missing: false, confidence: 'HIGH' }
    : { criteria: { EC1: s2Crit('EC-1'), EC4: s2Crit('EC-4'), EC5: s2Crit('EC-5'), EC6: s2Crit('EC-6'), EC7: s2Crit('EC-7'), EC8: s2Crit('EC-8'), EC9: s2Crit('EC-9') }, twin_label: 'DT_SELF', hil: false };
  container.screening.insertStageResult(projectId, {
    id: `sr_${callId}`, projectId, runId, llmCallId: callId, recordId, stage, decision, primaryCode,
    allCodes: [...allCodes], qaTotal: null, qaBand: null, needsHuman,
    needsHumanReasons: [...needsHumanReasons], quoteChecks: [], payload,
    derived: { decision, primaryCode, allCodes: [...allCodes], needsHuman, needsHumanReasons: [...needsHumanReasons], quoteChecks: [] },
    createdAt,
  });
}

describe('ReviewQueueSubFilters & SQL exclusion/review sub-filter parity', () => {
  it('derives EXCLUDE sub-filter options dynamically by stage, protocol criteria, and counts', () => {
    const s1 = buildExcludeSubFilterOptions({
      stage: 'STAGE_1',
      protocolCriteria: DEFAULT_ELIGIBILITY_CRITERIA,
      excludedByCode: { 'EC-1': 3, 'EC-2': 5, 'EC-3': 2 },
    });
    expect(s1.map((o) => o.id)).toEqual([null, 'EC-1', 'EC-2', 'EC-3']);
    expect(s1.map((o) => o.count)).toEqual([null, 3, 5, 2]);

    const s2 = buildExcludeSubFilterOptions({
      stage: 'STAGE_2',
      protocolCriteria: DEFAULT_ELIGIBILITY_CRITERIA,
      excludedByCode: { 'EC-1': 30, 'EC-4': 1200, 'EC-6': 400, 'EC-7': 744 },
    });
    expect(s2.map((o) => o.id)).toEqual([null, 'EC-1', 'EC-4', 'EC-5', 'EC-6', 'EC-7', 'EC-8', 'EC-9']);
    expect(s2.map((o) => o.count)).toEqual([null, 30, 1200, 0, 400, 744, 0, 0]);
    expect(s2.some((o) => o.id === 'EC-2' || o.id === 'EC-3')).toBe(false);

    const customCriteria: EligibilityCriterion[] = [{ code: 'EC-10', stage: 'STAGE_2_FT', title: 'Custom criterion ten', excludeIf: 'x' }];
    const customS2 = buildExcludeSubFilterOptions({ stage: 'STAGE_2', protocolCriteria: customCriteria, excludedByCode: { 'EC-10': 4, NONE: 1 } });
    expect(customS2.map((o) => o.id)).toEqual([null, 'EC-10', 'NONE']);
    expect(customS2[1]?.title).toBe('Custom criterion ten');
    expect(customS2[2]?.label).toBe('No code');

    const fallbackS2 = buildExcludeSubFilterOptions({ stage: 'STAGE_2', protocolCriteria: [], excludedByCode: { 'EC-1': 30, 'EC-9': 2, 'EC-4': 10, 'EC-2': 0 } });
    expect(fallbackS2.map((o) => o.id)).toEqual([null, 'EC-1', 'EC-4', 'EC-9']);

    const s3 = buildExcludeSubFilterOptions({ stage: 'STAGE_3', protocolCriteria: DEFAULT_ELIGIBILITY_CRITERIA, excludedByCode: {} });
    expect(s3).toEqual([]);
  });

  it('derives NEEDS_HUMAN sub-filters from actual counts and renders clean labels without raw snake-case tokens', () => {
    const nh = buildNeedsHumanSubFilterOptions({
      needsHumanByReason: { UNVERIFIED_QUOTE: 12, CRITERION_NEEDS_HUMAN: 4, GARBLED_FULLTEXT: 0 },
    });
    expect(nh).toEqual([
      { id: null, label: 'All', count: null },
      { id: 'UNVERIFIED_QUOTE', label: 'Unverified quote', count: 12 },
      { id: 'CRITERION_NEEDS_HUMAN', label: 'Criterion needs human', count: 4 },
    ]);

    const baseCounts = {
      totalCanonical: 100, screenedCount: 100, unscreenedCount: 0, includedCount: 50,
      excludedCount: 50, needsHumanCount: 16, humanReviewedCount: 0, disagreementWithV1Count: 0, benchmarkCount: 0,
    };
    const rawSnake = /\b(?:[A-Z][A-Z0-9]+_[A-Z0-9_]+|[a-z]+_[a-z_]+)\b/g;
    for (const props of [
      {
        stage: 'STAGE_2' as const, filter: 'EXCLUDE' as const, subFilter: 'EC-6',
        activeProtocol: mockProtocol as unknown as ProtocolVersionUiDto,
        counts: { ...baseCounts, excludedByCode: { 'EC-1': 5, 'EC-4': 20, 'EC-6': 25 } },
      },
      {
        stage: 'STAGE_2' as const, filter: 'NEEDS_HUMAN' as const, subFilter: 'UNVERIFIED_QUOTE',
        activeProtocol: mockProtocol as unknown as ProtocolVersionUiDto,
        counts: { ...baseCounts, needsHumanByReason: { UNVERIFIED_QUOTE: 12, MISSING_EVIDENCE: 4 } },
      },
    ]) {
      const text = extractRenderedText(renderToString(React.createElement(ReviewQueueSubFilters, { ...props, onSubFilterChange: () => {} })));
      expect([...text.matchAll(rawSnake)].map((m) => m[0])).toEqual([]);
    }

    const s2Html = renderToString(
      React.createElement(ReviewQueueSubFilters, {
        stage: 'STAGE_2', filter: 'EXCLUDE', subFilter: 'EC-6',
        activeProtocol: mockProtocol as unknown as ProtocolVersionUiDto,
        counts: { ...baseCounts, excludedByCode: { 'EC-1': 1, 'EC-6': 9 } },
        onSubFilterChange: () => {},
      })
    );
    expect(s2Html).toContain('EC-6');
    expect(s2Html).not.toContain('EC-2');
    expect(s2Html).not.toContain('EC-3');
  });

  it('matches excludedByCode and needsHumanByReason counts 1-to-1 with workbench subFilter queries across Stage 1 and Stage 2', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-subfilter-'));
    const container = await createContainer({ dbPath: path.join(tempDir, 'test.db'), backupDir: path.join(tempDir, 'backups') });
    try {
      const projectId = 'proj_sf';
      container.projects.insert({ id: projectId, name: 'SubFilter Test', description: 'Subfilter parity', createdAt: '2026-10-24T00:00:00Z', updatedAt: '2026-10-24T00:00:00Z' });
      const seeded = seedProtocolFromDocs(container, projectId);
      if (!seeded.ok) throw new Error(seeded.error);
      const pvId = seeded.value.id;

      const records: CanonicalRecord[] = Array.from({ length: 12 }, (_, idx) => {
        const i = idx + 1;
        return {
          id: `rec_${String(i).padStart(3, '0')}`, projectId, canonicalIntoId: null,
          title: `Paper ${i}`, titleNorm: `paper ${i}`, abstract: 'abs', doi: null, doiNorm: null,
          authors: `Author ${i}`, authorKeywords: '', indexTerms: '', venue: 'Conf', documentType: 'article',
          dbRecordId: null, citationCount: null, year: 2025, createdAt: '2026-10-24T00:00:00Z', updatedAt: '2026-10-24T00:00:00Z',
        };
      });
      container.identification.insertSearch(projectId, {
        id: 's1', projectId, sourceDb: 'IEEE Xplore', searchArm: 'S1', prismaColumn: 'DATABASES',
        platformInterface: 'web', searchDate: '2026-10-24', searchString: 'dt', filters: '', hitsReported: 12, notes: '', createdAt: '2026-10-24T00:00:00Z',
      });
      container.identification.saveBatchAtomic(projectId, {
        batch: {
          id: 'b1', projectId, searchId: 's1', format: 'IEEE_CSV', fileName: 't.csv', fileSha256: 'h',
          rowsInFile: 12, rowsInvalid: 0, rowsDupWithinFile: 0, rowsDupExisting: 0, rowsInserted: 12,
          automationRemovedCount: 0, automationRemovedReason: '', otherRemovedCount: 0, otherRemovedReason: '',
          isLegacy: false, notes: '', createdAt: '2026-10-24T00:00:00Z',
        },
        sourceRows: [], newRecords: records, updatedRecords: [], recordSources: [],
      });

      const addRun = (id: string, stage: 'STAGE_1' | 'STAGE_2', recIds: readonly string[], ts: string): void => {
        const run: RunRecord = {
          id, projectId, protocolVersionId: pvId, stage, runKind: 'PRODUCTION', provider: 'MOCK', modelId: 'mock-model',
          thinkingLevel: 'MINIMAL', temperature: null, serviceTier: null, maxOutputTokens: null, concurrency: 1, minDelayMs: 0,
          budgetCapUsd: 10, spentUsd: 0, status: 'COMPLETED', totalJobs: recIds.length, completedJobs: recIds.length, failedJobs: 0,
          promptSha256: 'p', schemaSha256: 's', modelDataSha256: null, pdfTokensPerPage: null, startedAt: null, finishedAt: null, createdAt: ts,
        };
        container.screening.insertRunWithJobs(projectId, run, recIds.map((r) => ({
          id: `j_${id}_${r}`, projectId, runId: id, recordId: r, status: 'SUCCEEDED' as const,
          attempts: 1, lastError: null, claimedBy: 'w', claimedAt: ts, createdAt: ts, updatedAt: ts,
        })));
        for (const r of recIds) {
          container.screening.insertLlmCall(projectId, {
            id: `c_${id}_${r}`, projectId, runId: id, jobId: `j_${id}_${r}`, recordId: r, provider: 'MOCK',
            attemptNumber: 1, modelId: 'mock-model', thinkingLevel: 'MINIMAL', status: 'completed', errorCode: null,
            errorMessage: null, interactionId: null, serviceTier: null, temperature: null, maxOutputTokens: null,
            inputMethod: 'text_only', pdfSha256: null, fileUri: null, requestHash: 'h', rawResponseText: '{}', rawRequestJson: '{}',
            inputTokens: 10, outputTokens: 10, thinkingTokens: 0, cachedTokens: 0, usageJson: '{}', costUsd: 0, warning: null,
            durationMs: 1, sdkVersion: null, createdAt: ts,
          });
        }
      };

      const s1Recs = records.map((r) => r.id);
      addRun('r1', 'STAGE_1', s1Recs, '2026-10-24T01:00:00Z');
      for (const i of [1, 2, 3, 4, 5, 6, 7, 8]) {
        insertResult(container, projectId, 'r1', `rec_${String(i).padStart(3, '0')}`, `c_r1_rec_${String(i).padStart(3, '0')}`, 'STAGE_1', 'INCLUDE', [], false, [], '2026-10-24T01:01:00Z');
      }
      insertResult(container, projectId, 'r1', 'rec_009', 'c_r1_rec_009', 'STAGE_1', 'EXCLUDE', ['EC-1'], false, [], '2026-10-24T01:01:00Z');
      insertResult(container, projectId, 'r1', 'rec_010', 'c_r1_rec_010', 'STAGE_1', 'EXCLUDE', ['EC-1'], false, [], '2026-10-24T01:01:00Z');
      insertResult(container, projectId, 'r1', 'rec_011', 'c_r1_rec_011', 'STAGE_1', 'EXCLUDE', ['EC-2'], true, ['LOW_CONFIDENCE_EXCLUDE'], '2026-10-24T01:01:00Z');
      insertResult(container, projectId, 'r1', 'rec_012', 'c_r1_rec_012', 'STAGE_1', 'INCLUDE', [], false, [], '2026-10-24T01:01:00Z');
      container.screening.insertHumanDecision(projectId, {
        id: 'hd_s1_9', projectId, recordId: 'rec_009', stage: 'STAGE_1', mode: 'STANDARD', sampleId: null,
        decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [], qaScoresJson: null, qaTotal: null, qaBand: null,
        rationale: 'include override', protocolVersionId: pvId, createdAt: '2026-10-24T01:05:00Z',
      });
      container.screening.insertHumanDecision(projectId, {
        id: 'hd_s1_12', projectId, recordId: 'rec_012', stage: 'STAGE_1', mode: 'STANDARD', sampleId: null,
        decision: 'EXCLUDE', primaryCode: 'EC-3', allCodes: ['EC-3'], qaScoresJson: null, qaTotal: null, qaBand: null,
        rationale: 'exclude override', protocolVersionId: pvId, createdAt: '2026-10-24T01:05:00Z',
      });

      addRun('r2', 'STAGE_2', s1Recs.slice(0, 9), '2026-10-24T02:00:00Z');
      const s2Specs: Array<[string, 'INCLUDE' | 'EXCLUDE', ExclusionCode[], boolean, NeedsHumanReason[]]> = [
        ['rec_001', 'EXCLUDE', ['EC-1'], false, []],
        ['rec_002', 'EXCLUDE', ['EC-4', 'EC-7'], false, []],
        ['rec_003', 'EXCLUDE', ['EC-5'], true, ['UNVERIFIED_QUOTE', 'UNVERIFIED_QUOTE']],
        ['rec_004', 'EXCLUDE', ['EC-6'], true, ['CRITERION_NEEDS_HUMAN']],
        ['rec_005', 'EXCLUDE', ['EC-7'], false, []],
        ['rec_006', 'EXCLUDE', ['EC-8'], false, []],
        ['rec_007', 'EXCLUDE', ['EC-9'], false, []],
        ['rec_008', 'EXCLUDE', ['EC-4'], false, []],
        ['rec_009', 'INCLUDE', [], true, ['UNVERIFIED_QUOTE']],
      ];
      for (const [recId, dec, codes, nh, reasons] of s2Specs) {
        insertResult(container, projectId, 'r2', recId, `c_r2_${recId}`, 'STAGE_2', dec, codes, nh, reasons, '2026-10-24T02:01:00Z');
      }
      container.screening.insertHumanDecision(projectId, {
        id: 'hd_s2_8', projectId, recordId: 'rec_008', stage: 'STAGE_2', mode: 'STANDARD', sampleId: null,
        decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [], qaScoresJson: null, qaTotal: null, qaBand: null,
        rationale: 'human include', protocolVersionId: pvId, createdAt: '2026-10-24T02:05:00Z',
      });
      container.screening.insertHumanDecision(projectId, {
        id: 'hd_s2_9', projectId, recordId: 'rec_009', stage: 'STAGE_2', mode: 'STANDARD', sampleId: null,
        decision: 'EXCLUDE', primaryCode: 'EC-6', allCodes: ['EC-6'], qaScoresJson: null, qaTotal: null, qaBand: null,
        rationale: 'human ec6', protocolVersionId: pvId, createdAt: '2026-10-24T02:05:00Z',
      });

      for (const stage of ['STAGE_1', 'STAGE_2'] as const) {
        const baseRes = getStage1ReviewWorkbench(container, projectId, { stage, filter: 'EXCLUDE', protocolVersionId: pvId });
        expect(baseRes.ok).toBe(true);
        if (!baseRes.ok) continue;
        const byCode = baseRes.value.counts.excludedByCode ?? {};
        expect(Object.values(byCode).reduce((a, b) => a + b, 0)).toBe(baseRes.value.counts.excludedCount);

        for (const [code, cnt] of Object.entries(byCode)) {
          const subRes = getStage1ReviewWorkbench(container, projectId, { stage, filter: 'EXCLUDE', subFilter: code, protocolVersionId: pvId });
          expect(subRes.ok).toBe(true);
          if (!subRes.ok) continue;
          expect(subRes.value.page?.totalFiltered).toBe(cnt);
          expect(subRes.value.items).toHaveLength(cnt);
          for (const item of subRes.value.items) {
            expect(item.status.effectiveDecision).toBe('EXCLUDE');
            expect(item.status.effectivePrimaryCode).toBe(code);
          }
        }
        for (const [reason, cnt] of Object.entries(baseRes.value.counts.needsHumanByReason ?? {})) {
          const nhRes = getStage1ReviewWorkbench(container, projectId, { stage, filter: 'NEEDS_HUMAN', subFilter: reason, protocolVersionId: pvId });
          expect(nhRes.ok).toBe(true);
          if (!nhRes.ok) continue;
          expect(nhRes.value.page?.totalFiltered).toBe(cnt);
          expect(nhRes.value.items).toHaveLength(cnt);
        }
      }

      const s2Base = getStage1ReviewWorkbench(container, projectId, { stage: 'STAGE_2', filter: 'EXCLUDE', protocolVersionId: pvId });
      expect(s2Base.ok).toBe(true);
      if (s2Base.ok) {
        expect(s2Base.value.counts.excludedByCode).toEqual({ 'EC-1': 1, 'EC-4': 1, 'EC-5': 1, 'EC-6': 2, 'EC-7': 1, 'EC-8': 1, 'EC-9': 1 });
        expect(s2Base.value.counts.needsHumanByReason).toEqual({ UNVERIFIED_QUOTE: 1, CRITERION_NEEDS_HUMAN: 1 });
      }
      const ec6Page = getStage1ReviewWorkbench(container, projectId, { stage: 'STAGE_2', filter: 'EXCLUDE', subFilter: 'EC-6', protocolVersionId: pvId });
      expect(ec6Page.ok).toBe(true);
      if (ec6Page.ok) expect(ec6Page.value.items.map((i) => i.record.id).sort()).toEqual(['rec_004', 'rec_009']);
    } finally {
      container.close();
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
