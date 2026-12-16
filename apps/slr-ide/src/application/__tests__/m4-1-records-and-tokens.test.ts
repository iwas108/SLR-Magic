import { describe, expect, it } from 'vitest';
import { createContainer } from '../../infra/container';
import {
  consumeRunConfirmationToken,
  registerRunConfirmationToken,
  selectTargetRecordsForStage,
  selectTargetRecordsForStage1,
} from '../use-cases/run-cost-guard';
import {
  controlStage1Run,
  previewStage1Run,
  startStage1Run,
} from '../use-cases/run-use-cases';
import {
  createProject,
  deleteProject,
  renameProject,
} from '../use-cases/project-use-cases';
import { restoreBackup } from '../use-cases/backup-use-cases';
import { CodingUseCases } from '../use-cases/coding-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import type { Stage4Payload } from '../../domain/coding/types';
import type { RunTargetScope } from '../use-cases/screening-dto';

describe('M4.1 Application - Records, Targets & Confirmation Tokens', () => {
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

  it('selectTargetRecordsForStage1 and token registry helpers behave correctly', async () => {
    const { container, projectId, protocolVersionId } = await setupTestProject();

    const selected = selectTargetRecordsForStage1(container, projectId, 'ALL_UNSCREENED');
    expect(selected).toEqual([]);

    registerRunConfirmationToken('test-expired-token', Date.now() - 20 * 60 * 1000);
    const expiredRes = consumeRunConfirmationToken('test-expired-token');
    expect(expiredRes.valid).toBe(false);
    expect(expiredRes.reason).toContain('expired');

    registerRunConfirmationToken('test-used-token');
    const firstUse = consumeRunConfirmationToken('test-used-token');
    expect(firstUse.valid).toBe(true);
    const secondUse = consumeRunConfirmationToken('test-used-token');
    expect(secondUse.valid).toBe(false);
    expect(secondUse.reason).toContain('already been used');

    const nonExistentToken = consumeRunConfirmationToken('never-registered-token');
    expect(nonExistentToken.valid).toBe(false);

    const badDelete = deleteProject(container, { projectId: 'non-existent-proj' });
    expect(badDelete.ok).toBe(false);

    const badRename = renameProject(container, { projectId: 'non-existent-proj', name: 'New' });
    expect(badRename.ok).toBe(false);

    const badBackupRestore = await restoreBackup(container, { backupId: 'non-existent-backup' });
    expect(badBackupRestore.ok).toBe(false);

    const codingUseCases = new CodingUseCases(container);
    expect(() =>
      codingUseCases.reviewCodingRecord({
        projectId,
        recordId: 'non-existent-rec',
        payload: { fields: {} } as unknown as Stage4Payload,
        reviewerId: 'reviewer-1',
      })
    ).toThrow('No current coding record found');

    const badProjPreview = previewStage1Run(container, 'non-existent-proj', {
      protocolVersionId,
      provider: 'MOCK',
      modelId: 'mock-stage1-v2',
      thinkingLevel: 'LOW',
      temperature: 1.0,
      serviceTier: 'standard',
      targetScope: 'ALL_UNSCREENED',
    });
    expect(badProjPreview.ok).toBe(false);

    const badProtoPreview = previewStage1Run(container, projectId, {
      protocolVersionId: 'non-existent-proto',
      provider: 'MOCK',
      modelId: 'mock-stage1-v2',
      thinkingLevel: 'LOW',
      temperature: 1.0,
      serviceTier: 'standard',
      targetScope: 'ALL_UNSCREENED',
    });
    expect(badProtoPreview.ok).toBe(false);

    const badProjStart = await startStage1Run(container, 'non-existent-proj', {
      protocolVersionId,
      runKind: 'PRODUCTION',
      provider: 'MOCK',
      modelId: 'mock-stage1-v2',
      thinkingLevel: 'LOW',
      temperature: 1.0,
      serviceTier: 'standard',
      targetScope: 'ALL_UNSCREENED',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 10,
      confirmedEstimate: { estimatedCostUsd: 1, confirmationHash: 'token' },
    });
    expect(badProjStart.ok).toBe(false);

    const badProtoStart = await startStage1Run(container, projectId, {
      protocolVersionId: 'non-existent-proto',
      runKind: 'PRODUCTION',
      provider: 'MOCK',
      modelId: 'mock-stage1-v2',
      thinkingLevel: 'LOW',
      temperature: 1.0,
      serviceTier: 'standard',
      targetScope: 'ALL_UNSCREENED',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 10,
      confirmedEstimate: { estimatedCostUsd: 1, confirmationHash: 'token' },
    });
    expect(badProtoStart.ok).toBe(false);

    const badRunControl = controlStage1Run(container, projectId, 'missing-run', 'PAUSE');
    expect(badRunControl.ok).toBe(false);

    const benchmarkOnly = selectTargetRecordsForStage(container, projectId, 'STAGE_1', 'BENCHMARK_ONLY');
    expect(benchmarkOnly).toEqual([]);

    const customLimit = selectTargetRecordsForStage(container, projectId, 'STAGE_1', 'CUSTOM_LIMIT', 5);
    expect(customLimit).toEqual([]);

    const stage2Unscreened = selectTargetRecordsForStage(container, projectId, 'STAGE_2', 'ALL_UNSCREENED');
    expect(stage2Unscreened).toEqual([]);

    const stage3Unscreened = selectTargetRecordsForStage(container, projectId, 'STAGE_3', 'ALL_UNSCREENED');
    expect(stage3Unscreened).toEqual([]);

    const allScope = selectTargetRecordsForStage(container, projectId, 'STAGE_1', 'ALL' as unknown as RunTargetScope);
    expect(allScope).toEqual([]);

    container.close();
  });
});
