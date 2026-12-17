import { describe, expect, it } from 'vitest';
import { createContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import {
  createDraftFromDocs,
  freezeProtocol,
  seedProtocolFromDocs,
  updateProtocolDraft,
} from '../use-cases/protocol-use-cases';
import { initProjectStageSettings } from '../use-cases/stage-settings-use-cases';
import { startStage1Run } from '../use-cases/run-use-cases';
import { submitHumanStage3Decision } from '../use-cases/review-use-cases';
import { executeStage4Run, reviewCodingRecord } from '../use-cases/coding-use-cases';
import { exportCodingLongCsv } from '../use-cases/coding-amendment-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { attachManualFullText } from '../use-cases/fulltext-use-cases';
import { createSimpleTestPdf } from './fixtures/m4-pdf-fixtures';

describe('M4.1.10 Fixes (Items 1, 2, 3, 5, 6)', () => {
  it('Item 1: startStage1Run refuses maxOutputTokens above model limit with message', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    const projectRes = createProject(container, { name: 'P1' });
    if (!projectRes.ok) throw new Error('Failed to create project');
    const projectId = projectRes.value.id;

    const seedRes = seedProtocolFromDocs(container, projectId);
    if (!seedRes.ok) throw new Error('Failed to seed protocol');
    initProjectStageSettings(container, projectId);

    const freezeRes = freezeProtocol(container, projectId, seedRes.value.id);
    if (!freezeRes.ok) throw new Error('Failed to freeze protocol');

    container.screening.insertApiModelsSnapshot([
      {
        modelId: 'gemini-4-argon',
        name: 'models/gemini-4-argon',
        displayName: 'Argon',
        description: 'Argon model',
        supportedGenerationMethods: ['generateContent', 'countTokens'],
        inputTokenLimit: 1048576,
        outputTokenLimit: 32768,
      },
    ]);

    // Model argon output token limit is 32768
    const runRes = await startStage1Run(container, projectId, {
      protocolVersionId: seedRes.value.id,
      stage: 'STAGE_1',
      runKind: 'PRODUCTION',
      targetScope: 'ALL_UNSCREENED',
      provider: 'MOCK',
      modelId: 'gemini-4-argon',
      thinkingLevel: 'HIGH',
      maxOutputTokens: 50000,
      departureReason: 'Test high limit',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 10,
    });

    expect(runRes.ok).toBe(false);
    if (!runRes.ok) {
      expect(runRes.code).toBe('VALIDATION_ERROR');
      expect(runRes.error).toBe('Argon allows at most 32768 output tokens.');
    }

    // Item 2 (M4.1.11): refuses if model output limit is unknown
    const unrefreshedRunRes = await startStage1Run(container, projectId, {
      protocolVersionId: seedRes.value.id,
      stage: 'STAGE_1',
      runKind: 'PRODUCTION',
      targetScope: 'ALL_UNSCREENED',
      provider: 'MOCK',
      modelId: 'gemini-unrefreshed-model',
      thinkingLevel: 'HIGH',
      maxOutputTokens: 2048,
      departureReason: 'Test unrefreshed',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 10,
    });
    expect(unrefreshedRunRes.ok).toBe(false);
    if (!unrefreshedRunRes.ok) {
      expect(unrefreshedRunRes.code).toBe('VALIDATION_ERROR');
      expect(unrefreshedRunRes.error).toBe('Output limit unknown for this model; refresh models');
    }
  });

  it('Item 2: Stage 3 human decision uses the QA thresholds of the Stage 3 result protocol version (no fallback)', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    const projectRes = createProject(container, { name: 'P2' });
    if (!projectRes.ok) throw new Error('Failed to create project');
    const projectId = projectRes.value.id;

    // Create record without Stage 3 result
    const recRes = createManualRecord(container, projectId, {
      title: 'Study 1',
      authors: 'Author',
      year: '2026',
      venue: 'Venue',
    });
    if (!recRes.ok || !recRes.value.recordId) throw new Error('Failed to create record');
    const recordId = recRes.value.recordId;

    // Error if missing result: no fallback to DEFAULT_QA_THRESHOLDS
    const noResultDec = submitHumanStage3Decision(container, projectId, {
      recordId,
      qaScores: { QA1: 1, QA2: 1 },
      rationale: 'Review without AI result',
    });
    expect(noResultDec.ok).toBe(false);
    if (!noResultDec.ok) {
      expect(noResultDec.code).toBe('NOT_FOUND');
      expect(noResultDec.error).toContain('Stage 3 result not found for record');
    }
  });

  it('Item 4 (M4.1.11): Stage 4 start requires an explicit protocolVersionId', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    const projectRes = createProject(container, { name: 'P3' });
    if (!projectRes.ok) throw new Error('Failed to create project');
    const projectId = projectRes.value.id;

    // Refuses when protocolVersionId is missing
    await expect(
      executeStage4Run(container, {
        projectId,
        protocolVersionId: '',
        modelId: 'mock-stage4-v2',
        thinkingLevel: 'HIGH',
        provider: 'MOCK',
      })
    ).rejects.toThrow('Stage 4 start requires an explicit protocolVersionId.');

    // Refuses when protocolVersionId is not found
    await expect(
      executeStage4Run(container, {
        projectId,
        protocolVersionId: 'missing-proto-id',
        modelId: 'mock-stage4-v2',
        thinkingLevel: 'HIGH',
        provider: 'MOCK',
      })
    ).rejects.toThrow('Protocol version missing-proto-id not found');
  });

  it('Item 3 (M4.1.11): Coding export uses protocol_version_id, throws on unmapped id, but legacy null rows do not throw and show "protocol version not recorded"', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    const projectRes = createProject(container, { name: 'P4' });
    if (!projectRes.ok) throw new Error('Failed to create project');
    const projectId = projectRes.value.id;

    const recRes = createManualRecord(container, projectId, {
      title: 'Study 4',
      authors: 'Author',
      year: '2026',
      venue: 'Venue',
    });
    if (!recRes.ok || !recRes.value.recordId) throw new Error('Failed to create record');
    const recId = recRes.value.recordId;

    await attachManualFullText(container, projectId, {
      recordId: recId,
      fileName: 'rec.pdf',
      rawContent: await createSimpleTestPdf('Study 4', 'Some content'),
    });
    const nowIso = container.clock.nowIso();
    container.screening.insertHumanDecision(projectId, {
      id: `dec-s1-${recId}`, projectId, recordId: recId, stage: 'STAGE_1', mode: 'STANDARD',
      sampleId: null, decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [], qaScoresJson: null,
      qaTotal: null, qaBand: null, rationale: 'Stage 1 include', protocolVersionId: null, createdAt: nowIso,
    });
    container.screening.insertHumanDecision(projectId, {
      id: `dec-s2-${recId}`, projectId, recordId: recId, stage: 'STAGE_2', mode: 'STANDARD',
      sampleId: null, decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [], qaScoresJson: null,
      qaTotal: null, qaBand: null, rationale: 'Stage 2 include', protocolVersionId: null, createdAt: nowIso,
    });

    // 1. Legacy record with protocolVersionId = null: does NOT throw, shows "protocol version not recorded"
    container.coding.insertCodingRecord(projectId, {
      id: 'cod-legacy',
      projectId,
      recordId: recId,
      protocolVersionId: null,
      coderType: 'AI',
      coderId: 'mock',
      codebookVersion: '1.0.0',
      codebookSha256: 'abc',
      promptTemplateId: 'stage4_v1',
      promptHash: 'def',
      llmAuditLogId: null,
      payload: {
        evidence: [],
        fields: {
          system_goal: {
            codes: ['monitoring'],
            confidence: 'HIGH',
            needs_review: false,
          },
        },
      },
      validation: { status: 'VALID', flags: [], unverifiedQuotes: [] },
      derived: {} as never,
      status: 'VALID',
      supersededBy: null,
      createdAt: '2026-10-23T00:00:00Z',
    });

    const csvLegacy = exportCodingLongCsv(container, projectId);
    expect(csvLegacy).toContain('protocol version not recorded');

    // 1b. Legacy record review must not use semver lookup; throws that protocol version is not recorded
    expect(() =>
      reviewCodingRecord(container, {
        projectId,
        recordId: recId,
        payload: { evidence: [], fields: {} },
        reviewerId: 'researcher',
      })
    ).toThrow(`Cannot review record ${recId}: protocol version not recorded.`);

    // 2. Record with non-null unmapped protocolVersionId: throws
    container.coding.insertCodingRecord(projectId, {
      id: 'cod-bad-id',
      projectId,
      recordId: recId,
      protocolVersionId: 'nonexistent-proto-id',
      coderType: 'AI',
      coderId: 'mock',
      codebookVersion: '1.0.0',
      codebookSha256: 'abc',
      promptTemplateId: 'stage4_v1',
      promptHash: 'def',
      llmAuditLogId: null,
      payload: {
        evidence: [],
        fields: {
          system_goal: {
            codes: ['monitoring'],
            confidence: 'HIGH',
            needs_review: false,
          },
        },
      },
      validation: { status: 'VALID', flags: [], unverifiedQuotes: [] },
      derived: {} as never,
      status: 'VALID',
      supersededBy: null,
      createdAt: '2026-10-24T00:00:00Z',
    });

    expect(() => exportCodingLongCsv(container, projectId)).toThrow(
      `Protocol version nonexistent-proto-id not found for record ${recId}`
    );
  });

  it('Item 5 & Item 6: executeCreateDraft keeps parent QA thresholds and supersedes parent in one transaction', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    const projectRes = createProject(container, { name: 'P5' });
    if (!projectRes.ok) throw new Error('Failed to create project');
    const projectId = projectRes.value.id;

    const seedRes = seedProtocolFromDocs(container, projectId);
    if (!seedRes.ok) throw new Error('Failed to seed protocol');
    const draft1 = seedRes.value;

    // Update parent draft with custom QA thresholds
    const customThresholds = { highMin: 7.5, moderateMin: 4.5 };
    const updateRes = updateProtocolDraft(container, projectId, draft1.id, {
      qaThresholds: customThresholds,
    });
    expect(updateRes.ok).toBe(true);

    // Create new draft from docs
    const draft2Res = createDraftFromDocs(container, projectId, draft1.id, {
      changeNote: 'Reload from docs with custom thresholds preserved',
    });
    expect(draft2Res.ok).toBe(true);
    if (!draft2Res.ok) return;

    // Item 6: parent's QA thresholds are kept
    expect(draft2Res.value.qaThresholds).toEqual(customThresholds);

    // Item 5: parent is marked SUPERSEDED
    const parentAfter = container.protocols.findById(projectId, draft1.id);
    expect(parentAfter?.status).toBe('SUPERSEDED');
    expect(draft2Res.value.status).toBe('DRAFT');
    expect(draft2Res.value.semver).toBe(draft1.semver); // draft-from-draft keeps semver
  });
});
