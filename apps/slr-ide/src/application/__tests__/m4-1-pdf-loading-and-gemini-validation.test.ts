import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createContainer } from '../../infra/container';
import { clearConfirmationTokensForTesting, computeRunConfirmationHash } from '../use-cases/run-cost-guard';
import { loadRecordPdfDocument, resolveSupportedScreeningStage, listEligibleCanonicalRecordsForStage } from '../use-cases/run-stage-helper';
import { getResolvedPdfRoot } from '../use-cases/pdf-storage-config';
import { startStage1Run } from '../use-cases/run-use-cases';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { generateUlid } from '../../domain/shared/ulid';
import type { ServiceTier } from '../../domain/screening/types';

function testUlid(): string {
  return generateUlid(Date.now(), crypto.randomBytes(10));
}

describe('M4.1 Application - PDF Loading and Gemini Run Validation', () => {
  async function setupTestProject() {
    const container = await createContainer({ dbPath: ':memory:' });
    const projRes = createProject(container, {
      name: 'M4.1 Test Project',
      description: 'Testing M4.1 use cases',
    });
    if (!projRes.ok) throw new Error('Failed to create test project');
    const projectId = projRes.value.id;

    const seedRes = seedProtocolFromDocs(container, projectId);
    if (!seedRes.ok) throw new Error('Failed to seed protocol');
    const freezeRes = freezeProtocol(container, projectId, seedRes.value.id);
    if (!freezeRes.ok) throw new Error('Failed to freeze protocol');
    const protocolVersionId = freezeRes.value.id;

    return { container, projectId, protocolVersionId };
  }

  it('loads PDF documents in inline and files modes and enforces limit guards', async () => {
    const { container, projectId, protocolVersionId } = await setupTestProject();

    const pdfRes = loadRecordPdfDocument(container, projectId, 'rec-non-existent');
    expect(pdfRes.isEligible).toBe(false);
    expect(pdfRes.pdfDocument).toBeNull();
    expect(pdfRes.pageCount).toBe(0);

    const recRes = createManualRecord(container, projectId, {
      title: 'Paper with fulltext',
      authors: 'Author',
      year: '2026',
      doi: '10.1234/rec-ft',
      abstract: 'abstract',
    });
    if (!recRes.ok) throw new Error('Failed to create manual record');
    const recId = recRes.value.recordId!;
    const fileIdOver = testUlid();
    container.fulltexts.insertFileWithTextsAndEvent(
      projectId,
      {
        id: fileIdOver,
        projectId,
        recordId: recId,
        fileName: 'huge.pdf',
        fileSha256: 'abcd',
        matchedBy: 'MANUAL',
        sizeBytes: 55 * 1024 * 1024,
        pageCount: 1,
        relativePath: 'test/huge.pdf',
        createdAt: '2026-10-21T10:00:00Z',
      },
      [{ id: testUlid(), projectId, fileId: fileIdOver, pageNumber: 1, textRaw: 'Page 1', textNorm: 'page 1', createdAt: '2026-10-21T10:00:00Z' }],
      {
        id: testUlid(),
        projectId,
        recordId: recId,
        fileId: fileIdOver,
        source: 'MANUAL',
        status: 'RETRIEVED',
        notRetrievedReason: null,
        detailJson: '{}',
        createdAt: '2026-10-21T10:00:00Z',
      },
      {
        id: testUlid(),
        projectId,
        fileId: fileIdOver,
        status: 'OK',
        reasonsJson: '[]',
        titleSimilarity: 1.0,
        matchedRule: 'NONE',
        settingsJson: '{}',
        settingsHash: 'hash',
        checkedAt: '2026-10-21T10:00:00Z',
      }
    );
    const pdfResOver = loadRecordPdfDocument(container, projectId, recId);
    expect(pdfResOver.exceedsLimits).toBe(true);
    expect(pdfResOver.pdfDocument).toBeNull();

    const minimalRecord = createManualRecord(container, projectId, {
      title: 'Minimal Record With Only Title',
    });
    expect(minimalRecord.ok).toBe(true);

    const pdfRoot = getResolvedPdfRoot();
    const relNormal = `pdfs/${projectId}/normal.pdf`;
    const absNormal = path.resolve(pdfRoot, relNormal);
    fs.mkdirSync(path.dirname(absNormal), { recursive: true });
    fs.writeFileSync(absNormal, '%PDF-1.4 dummy content');

    const fileIdNormal = testUlid();
    container.fulltexts.insertFileWithTextsAndEvent(
      projectId,
      {
        id: fileIdNormal,
        projectId,
        recordId: recId,
        fileName: 'normal.pdf',
        fileSha256: 'abcd1234',
        matchedBy: 'MANUAL',
        sizeBytes: 1024,
        pageCount: 1,
        relativePath: relNormal,
        createdAt: '2026-10-21T10:05:00Z',
      },
      [{ id: testUlid(), projectId, fileId: fileIdNormal, pageNumber: 1, textRaw: 'Normal Page', textNorm: 'normal page', createdAt: '2026-10-21T10:05:00Z' }],
      {
        id: testUlid(),
        projectId,
        recordId: recId,
        fileId: fileIdNormal,
        source: 'MANUAL',
        status: 'RETRIEVED',
        notRetrievedReason: null,
        detailJson: '{}',
        createdAt: '2026-10-21T10:05:00Z',
      },
      {
        id: testUlid(),
        projectId,
        fileId: fileIdNormal,
        status: 'OK',
        reasonsJson: '[]',
        titleSimilarity: 1.0,
        matchedRule: 'NONE',
        settingsJson: '{}',
        settingsHash: 'hash',
        checkedAt: '2026-10-21T10:05:00Z',
      }
    );
    const pdfResNormal = loadRecordPdfDocument(container, projectId, recId);
    expect(pdfResNormal.isEligible).toBe(true);
    expect(pdfResNormal.exceedsLimits).toBe(false);
    expect(pdfResNormal.pdfDocument?.mode).toBe('inline');

    const relLarge = `pdfs/${projectId}/large.pdf`;
    const absLarge = path.resolve(pdfRoot, relLarge);
    fs.writeFileSync(absLarge, '%PDF-1.4 dummy large content');

    const fileIdLarge = testUlid();
    container.fulltexts.insertFileWithTextsAndEvent(
      projectId,
      {
        id: fileIdLarge,
        projectId,
        recordId: recId,
        fileName: 'large.pdf',
        fileSha256: 'abcd5678',
        matchedBy: 'MANUAL',
        sizeBytes: 25 * 1024 * 1024,
        pageCount: 1,
        relativePath: relLarge,
        createdAt: '2026-10-21T10:10:00Z',
      },
      [{ id: testUlid(), projectId, fileId: fileIdLarge, pageNumber: 1, textRaw: 'Large Page', textNorm: 'large page', createdAt: '2026-10-21T10:10:00Z' }],
      {
        id: testUlid(),
        projectId,
        recordId: recId,
        fileId: fileIdLarge,
        source: 'MANUAL',
        status: 'RETRIEVED',
        notRetrievedReason: null,
        detailJson: '{}',
        createdAt: '2026-10-21T10:10:00Z',
      },
      {
        id: testUlid(),
        projectId,
        fileId: fileIdLarge,
        status: 'OK',
        reasonsJson: '[]',
        titleSimilarity: 1.0,
        matchedRule: 'NONE',
        settingsJson: '{}',
        settingsHash: 'hash',
        checkedAt: '2026-10-21T10:10:00Z',
      }
    );
    const pdfResLarge = loadRecordPdfDocument(container, projectId, recId);
    expect(pdfResLarge.isEligible).toBe(true);
    expect(pdfResLarge.exceedsLimits).toBe(false);
    expect(pdfResLarge.pdfDocument?.mode).toBe('files');

    const defaultHash = computeRunConfirmationHash({
      projectId,
      protocolVersionId,
      stage: 'STAGE_1',
      provider: 'MOCK',
      modelId: 'mock-stage1-v2',
      thinkingLevel: 'LOW',
      recordIds: ['rec-1'],
      promptSha256: 'prompt-hash',
      schemaSha256: 'schema-hash',
      estimatedCostUsd: 0.05,
    });
    expect(defaultHash).toBeDefined();

    expect(resolveSupportedScreeningStage('stage_2').ok).toBe(true);
    expect(resolveSupportedScreeningStage('STAGE_3').ok).toBe(true);
    expect(resolveSupportedScreeningStage(undefined).ok).toBe(true);
    expect(resolveSupportedScreeningStage('STAGE_99').ok).toBe(false);

    const s2Pool = listEligibleCanonicalRecordsForStage(container, projectId, 'STAGE_2');
    expect(Array.isArray(s2Pool)).toBe(true);
    const s3Pool = listEligibleCanonicalRecordsForStage(container, projectId, 'STAGE_3');
    expect(Array.isArray(s3Pool)).toBe(true);

    const geminiMissingCap = await startStage1Run(container, projectId, {
      protocolVersionId,
      runKind: 'PRODUCTION',
      provider: 'GEMINI',
      modelId: 'gemini-2.5-flash',
      thinkingLevel: 'LOW',
      temperature: 1.0,
      serviceTier: 'standard',
      targetScope: 'ALL_UNSCREENED',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 0,
    });
    expect(geminiMissingCap.ok).toBe(false);

    const geminiMissingToken = await startStage1Run(container, projectId, {
      protocolVersionId,
      runKind: 'PRODUCTION',
      provider: 'GEMINI',
      modelId: 'gemini-2.5-flash',
      thinkingLevel: 'LOW',
      temperature: 1.0,
      serviceTier: 'standard',
      targetScope: 'ALL_UNSCREENED',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 10,
    });
    expect(geminiMissingToken.ok).toBe(false);

    const geminiMismatchToken = await startStage1Run(container, projectId, {
      protocolVersionId,
      runKind: 'PRODUCTION',
      provider: 'GEMINI',
      modelId: 'gemini-2.5-flash',
      thinkingLevel: 'LOW',
      temperature: 1.0,
      serviceTier: 'standard',
      targetScope: 'ALL_UNSCREENED',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 10,
      confirmedEstimate: {
        estimatedCostUsd: 1.0,
        confirmationHash: 'wrong-hash',
      },
    });
    expect(geminiMismatchToken.ok).toBe(false);

    const geminiBadTier = await startStage1Run(container, projectId, {
      protocolVersionId,
      runKind: 'PRODUCTION',
      provider: 'GEMINI',
      modelId: 'gemini-2.5-flash',
      thinkingLevel: 'LOW',
      temperature: 1.0,
      serviceTier: 'flex' as unknown as ServiceTier,
      targetScope: 'ALL_UNSCREENED',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 10,
    });
    expect(geminiBadTier.ok).toBe(false);

    clearConfirmationTokensForTesting();
    container.close();
  });
});
