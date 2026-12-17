import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  applyBackupRetention,
  createAndVerifyBackup,
  createBackup,
} from '../use-cases/backup-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { remediateTechnicalErrorOutcomes } from '../use-cases/remediate-technical-errors-use-cases';
import { startStage1Run } from '../use-cases/run-use-cases';
import { getSystemStatus, updateSystemSettings } from '../use-cases/system-use-cases';
import { createContainer, type AppContainer } from '@/infra/container';
import type { BackupProgressInfo } from '../ports';

describe('Backup policy, manual snapshot, retention, and migration deduplication', () => {
  let tempDir: string;
  let backupDir: string;
  let container: AppContainer;
  let projectId: string;
  let protocolId: string;
  let recordId: string;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-backup-policy-'));
    backupDir = path.join(tempDir, 'backups');
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir,
    });

    const proj = createProject(container, { name: 'Backup Policy Project' });
    if (!proj.ok) throw new Error(proj.error);
    projectId = proj.value.id;

    const draft = seedProtocolFromDocs(container, projectId);
    if (!draft.ok) throw new Error(draft.error);
    const frozen = freezeProtocol(container, projectId, draft.value.id);
    if (!frozen.ok) throw new Error(frozen.error);
    protocolId = frozen.value.id;

    const rec = createManualRecord(container, projectId, {
      title: 'Study A',
      authors: 'Ada Lovelace',
      abstract: 'Digital twin abstract',
      year: '2025',
    });
    if (!rec.ok || !rec.value.recordId) throw new Error(rec.ok ? 'Missing recordId' : rec.error);
    recordId = rec.value.recordId;
  });

  afterEach(() => {
    container.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('defaults Automatic backups to OFF and persists updates', () => {
    expect(getSystemStatus(container).settings.automaticBackups).toBe('OFF');

    const daily = updateSystemSettings(container, { automaticBackups: 'ONCE_PER_DAY' });
    expect(daily.automaticBackups).toBe('ONCE_PER_DAY');
    expect(getSystemStatus(container).settings.automaticBackups).toBe('ONCE_PER_DAY');

    const every = updateSystemSettings(container, {
      automaticBackups: 'EVERY_PRODUCTION_RUN',
    });
    expect(every.automaticBackups).toBe('EVERY_PRODUCTION_RUN');
  });

  it('skips backup and logs "backup skipped by setting" on production runs and remediation when OFF', async () => {
    const runRes = await startStage1Run(container, projectId, {
      protocolVersionId: protocolId,
      runKind: 'PRODUCTION',
      provider: 'MOCK',
      modelId: 'mock-stage1',
      thinkingLevel: 'LOW',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 0,
      targetScope: 'ALL_UNSCREENED',
    });
    expect(runRes.ok).toBe(true);
    expect(container.backups.listAll()).toHaveLength(0);

    const eventsAfterRun = container.auditEvents.listByProject(projectId);
    const skipRunEvent = eventsAfterRun.find((e) => e.eventType === 'BACKUP_SKIPPED');
    expect(skipRunEvent).toBeDefined();
    expect(skipRunEvent?.payloadJson).toContain('backup skipped by setting');

    if (!runRes.ok) return;

    // Seed a technical error candidate for remediation APPLY using the run we just created
    const recId = recordId;
    const fakeRunId = runRes.value.id;
    const nowIso = container.clock.nowIso();
    container.sqlite
      .prepare(`UPDATE runs SET status = 'COMPLETED' WHERE id = ?`)
      .run(fakeRunId);
    const job = container.screening.listJobsByRun(projectId, fakeRunId)[0]!;
    container.screening.insertLlmCall(projectId, {
      id: 'call-rem-1',
      projectId,
      runId: fakeRunId,
      jobId: job.id,
      recordId: recId,
      attemptNumber: 1,
      provider: 'MOCK',
      modelId: 'mock-stage1',
      thinkingLevel: 'LOW',
      status: 'completed',
      errorCode: 'PDF_LIMIT_EXCEEDED',
      errorMessage: 'PDF_LIMIT_EXCEEDED',
      interactionId: null,
      serviceTier: 'standard',
      temperature: 1,
      maxOutputTokens: 8192,
      inputMethod: 'text_only',
      pdfSha256: null,
      fileUri: null,
      requestHash: 'call-rem-1',
      rawResponseText: '{}',
      rawRequestJson: null,
      inputTokens: 10,
      outputTokens: 10,
      thinkingTokens: 0,
      cachedTokens: 0,
      usageJson: null,
      costUsd: 0,
      durationMs: 10,
      warning: null,
      sdkVersion: '2.30.0',
      createdAt: nowIso,
    });
    container.screening.insertStageResult(projectId, {
      id: 'sr-rem-1',
      projectId,
      runId: fakeRunId,
      llmCallId: 'call-rem-1',
      recordId: recId,
      stage: 'STAGE_1',
      payload: { absent: true, reason: 'PDF_LIMIT_EXCEEDED' },
      derived: {
        decision: 'EXCLUDE',
        primaryCode: 'EC-4',
        allCodes: ['EC-4'],
        needsHuman: true,
        needsHumanReasons: ['PDF_LIMIT_EXCEEDED'],
        quoteChecks: [],
      },
      decision: 'EXCLUDE',
      primaryCode: 'EC-4',
      allCodes: ['EC-4'],
      qaTotal: null,
      qaBand: null,
      needsHuman: true,
      needsHumanReasons: ['PDF_LIMIT_EXCEEDED'],
      quoteChecks: [],
      outcomeStatus: 'ASSESSED',
      createdAt: nowIso,
    });

    const dry = await remediateTechnicalErrorOutcomes(container, projectId, { mode: 'DRY_RUN' });
    expect(dry.ok).toBe(true);
    if (!dry.ok) return;

    const apply = await remediateTechnicalErrorOutcomes(container, projectId, {
      mode: 'APPLY',
      expectedDryRunHash: dry.value.dryRunHash,
    });
    expect(apply.ok).toBe(true);
    if (!apply.ok) return;
    expect(apply.value.backupPath).toBeNull();
    expect(apply.value.backupSha256).toBeNull();
    expect(container.backups.listAll()).toHaveLength(0);

    const skipEvents = container.auditEvents
      .listByProject(projectId)
      .filter((e) => e.eventType === 'BACKUP_SKIPPED');
    expect(skipEvents).toHaveLength(2);
    expect(skipEvents[1]?.payloadJson).toContain('backup skipped by setting');
  });

  it('enforces ONCE_PER_DAY policy across production runs', async () => {
    updateSystemSettings(container, { automaticBackups: 'ONCE_PER_DAY' });

    const first = await startStage1Run(container, projectId, {
      protocolVersionId: protocolId,
      runKind: 'PRODUCTION',
      provider: 'MOCK',
      modelId: 'mock-stage1',
      thinkingLevel: 'LOW',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 0,
      targetScope: 'ALL_UNSCREENED',
    });
    expect(first.ok).toBe(true);
    expect(container.backups.listAll().filter((b) => b.trigger === 'PRE_RUN')).toHaveLength(1);

    const second = await startStage1Run(container, projectId, {
      protocolVersionId: protocolId,
      runKind: 'PRODUCTION',
      provider: 'MOCK',
      modelId: 'mock-stage1',
      thinkingLevel: 'LOW',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 0,
      targetScope: 'ALL_UNSCREENED',
    });
    expect(second.ok).toBe(true);
    expect(container.backups.listAll().filter((b) => b.trigger === 'PRE_RUN')).toHaveLength(1);

    const skipEvents = container.auditEvents
      .listByProject(projectId)
      .filter((e) => e.eventType === 'BACKUP_SKIPPED');
    expect(skipEvents.some((e) => e.payloadJson.includes('backup skipped by daily limit'))).toBe(true);
  });

  it('creates manual snapshot via temp file, reports progress, verifies, and retains newest 3 per trigger', async () => {
    const progressCalls: BackupProgressInfo[] = [];
    const createdIds: string[] = [];

    for (let i = 0; i < 4; i++) {
      await new Promise((r) => setTimeout(r, 15));
      const res = await createAndVerifyBackup(container, {
        trigger: 'MANUAL',
        notes: `Manual ${i + 1}`,
        onProgress: (p) => progressCalls.push(p),
      });
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.value.verification.integrityOk).toBe(true);
        createdIds.push(res.value.backup.id);
      }
    }

    expect(progressCalls.length).toBeGreaterThan(0);

    // Only newest 3 MANUAL backups remain on disk and in DB
    const remaining = container.backups.listAll().filter((b) => b.trigger === 'MANUAL');
    expect(remaining).toHaveLength(3);
    expect(remaining.map((b) => b.id)).not.toContain(createdIds[0]);

    const filesOnDisk = fs.readdirSync(backupDir);
    expect(filesOnDisk.every((f) => !f.endsWith('.tmp'))).toBe(true);
    expect(filesOnDisk).toHaveLength(3);

    // Deletion is logged in audit_events
    const deletedEvents = container.auditEvents
      .listGlobal()
      .filter((e) => e.eventType === 'BACKUP_DELETED');
    expect(deletedEvents).toHaveLength(1);
    expect(deletedEvents[0]?.entityId).toBe(createdIds[0]);

    // Also create a PRE_RUN backup to verify retention is per-trigger
    const preRunRes = await createBackup(container, { trigger: 'PRE_RUN', notes: 'keep me' });
    expect(preRunRes.ok).toBe(true);
    const prunedPreRun = await applyBackupRetention(container, 'PRE_RUN');
    expect(prunedPreRun).toHaveLength(0);
    expect(container.backups.listAll()).toHaveLength(4);
  });
});
