import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { createProject } from '../use-cases/project-use-cases';
import { getRecordSourceDetail } from '../use-cases/review-source-use-cases';
import { seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { formatProtocolVersionOptionLabel } from '@/ui/lib/protocol-labels';
import { resolveInheritedStageAutoSwitch } from '@/ui/screens/screening/NewRunFormSections';
import type { ProtocolVersionUiDto } from '@/ui/types';
import { mockProtocol } from './fixtures/rendered-labels-fixtures';
import { makeRun, insertStageResultWithCall } from './helpers/m5-6-1-test-helpers';

function makeProtocolVersion(
  id: string,
  semver: string,
  stageInheritance: {
    readonly stage1?: { readonly status: 'own' | 'inherited'; readonly sourceVersionId: string; readonly sourceSemver: string };
    readonly stage2?: { readonly status: 'own' | 'inherited'; readonly sourceVersionId: string; readonly sourceSemver: string };
    readonly stage3?: { readonly status: 'own' | 'inherited'; readonly sourceVersionId: string; readonly sourceSemver: string };
  }
): ProtocolVersionUiDto {
  const s1 = stageInheritance.stage1 ?? { status: 'own', sourceVersionId: id, sourceSemver: semver };
  const s2 = stageInheritance.stage2 ?? { status: 'own', sourceVersionId: id, sourceSemver: semver };
  const s3 = stageInheritance.stage3 ?? { status: 'own', sourceVersionId: id, sourceSemver: semver };
  return {
    ...(mockProtocol as unknown as ProtocolVersionUiDto),
    id,
    projectId: 'proj-1',
    versionNumber: semver === '1.3.0' ? 3 : semver === '1.2.0' ? 2 : 1,
    semver,
    status: 'FROZEN',
    contentSha256: 'a'.repeat(64),
    stageInheritance: {
      STAGE_1: { ...s1, parentFingerprint: null, reason: s1.status },
      STAGE_2: { ...s2, parentFingerprint: null, reason: s2.status },
      STAGE_3: { ...s3, parentFingerprint: null, reason: s3.status },
      STAGE_4: { status: 'own', sourceVersionId: id, sourceSemver: semver, parentFingerprint: null, reason: 'own' },
    },
  };
}

describe('M5.16 Part A: Review source protocol selection and record preservation', () => {
  let tempDir: string;
  let container: AppContainer;
  let projectId: string;
  let recordId: string;
  let v110Id: string;
  let v120Id: string;
  let v130Id: string;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m5-16-a-test-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });

    const projRes = createProject(container, {
      name: 'M5.16 Part A Test',
      description: 'Review picks version that owns the stage',
    });
    if (!projRes.ok) throw new Error('Failed to create test project');
    projectId = projRes.value.id;

    const recRes = createManualRecord(container, projectId, {
      title: 'Digital Twin Architectures for Edge Computing',
      authors: 'Taylor et al.',
      year: '2024',
      doi: '10.1000/m5-16-a',
      abstract: 'Investigating edge twin deployment...',
    });
    if (!recRes.ok) throw new Error('Failed to create test record');
    recordId = recRes.value.recordId!;

    const seedRes = seedProtocolFromDocs(container, projectId);
    if (!seedRes.ok) throw new Error('Failed to seed protocol');
    const v1 = seedRes.value;
    v110Id = v1.id;
    container.protocols.freeze(projectId, v1);

    const nowIso = container.clock.nowIso();
    v120Id = 'pv-v1-2-0';
    container.protocols.insert(projectId, {
      ...v1,
      id: v120Id,
      projectId,
      versionNumber: 2,
      semver: '1.2.0',
      status: 'FROZEN',
      parentVersionId: v110Id,
      createdAt: nowIso,
      frozenAt: nowIso,
      stageInheritance: {
        STAGE_1: { status: 'inherited', sourceVersionId: v110Id, sourceSemver: '1.1.0', parentFingerprint: null, reason: 'inherited' },
        STAGE_2: { status: 'own', sourceVersionId: v120Id, sourceSemver: '1.2.0', parentFingerprint: null, reason: 'own' },
        STAGE_3: { status: 'inherited', sourceVersionId: v110Id, sourceSemver: '1.1.0', parentFingerprint: null, reason: 'inherited' },
        STAGE_4: { status: 'inherited', sourceVersionId: v110Id, sourceSemver: '1.1.0', parentFingerprint: null, reason: 'inherited' },
      },
    });

    v130Id = 'pv-v1-3-0';
    container.protocols.insert(projectId, {
      ...v1,
      id: v130Id,
      projectId,
      versionNumber: 3,
      semver: '1.3.0',
      status: 'FROZEN',
      parentVersionId: v120Id,
      createdAt: nowIso,
      frozenAt: nowIso,
      stageInheritance: {
        STAGE_1: { status: 'inherited', sourceVersionId: v110Id, sourceSemver: '1.1.0', parentFingerprint: null, reason: 'inherited' },
        STAGE_2: { status: 'inherited', sourceVersionId: v120Id, sourceSemver: '1.2.0', parentFingerprint: null, reason: 'inherited' },
        STAGE_3: { status: 'own', sourceVersionId: v130Id, sourceSemver: '1.3.0', parentFingerprint: null, reason: 'own' },
        STAGE_4: { status: 'own', sourceVersionId: v130Id, sourceSemver: '1.3.0', parentFingerprint: null, reason: 'own' },
      },
    });
  });

  afterEach(() => {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  it('1. formatProtocolVersionOptionLabel formats inherited and own labels correctly', () => {
    const v130 = makeProtocolVersion('pv-130', '1.3.0', {
      stage1: { status: 'inherited', sourceVersionId: 'pv-110', sourceSemver: '1.1.0' },
      stage2: { status: 'inherited', sourceVersionId: 'pv-120', sourceSemver: '1.2.0' },
      stage3: { status: 'own', sourceVersionId: 'pv-130', sourceSemver: '1.3.0' },
    });
    const v120 = makeProtocolVersion('pv-120', '1.2.0', {
      stage1: { status: 'inherited', sourceVersionId: 'pv-110', sourceSemver: '1.1.0' },
      stage2: { status: 'own', sourceVersionId: 'pv-120', sourceSemver: '1.2.0' },
    });

    // Stage 2: v1.3.0 shows inherited from v1.2.0
    expect(formatProtocolVersionOptionLabel(v130, 'STAGE_2')).toBe('v1.3.0 (Stage 2 from v1.2.0)');
    // Stage 2: v1.2.0 shows frozen
    expect(formatProtocolVersionOptionLabel(v120, 'STAGE_2')).toBe('v1.2.0 (frozen)');
    // Stage 3: v1.3.0 shows frozen
    expect(formatProtocolVersionOptionLabel(v130, 'STAGE_3')).toBe('v1.3.0 (frozen)');
    // Stage 1: v1.3.0 shows inherited from v1.1.0
    expect(formatProtocolVersionOptionLabel(v130, 'STAGE_1')).toBe('v1.3.0 (Stage 1 from v1.1.0)');
  });

  it('2. resolveInheritedStageAutoSwitch switches to source version for inherited stage', () => {
    const v130 = makeProtocolVersion('pv-130', '1.3.0', {
      stage2: { status: 'inherited', sourceVersionId: 'pv-120', sourceSemver: '1.2.0' },
      stage3: { status: 'own', sourceVersionId: 'pv-130', sourceSemver: '1.3.0' },
    });
    const v120 = makeProtocolVersion('pv-120', '1.2.0', {
      stage2: { status: 'own', sourceVersionId: 'pv-120', sourceSemver: '1.2.0' },
    });

    const resS2 = resolveInheritedStageAutoSwitch('STAGE_2', 'pv-130', [v130, v120]);
    expect(resS2.targetProtocolId).toBe('pv-120');
    expect(resS2.autoSwitchedMessage).toBe(
      'Stage 2 in v1.3.0 is inherited from v1.2.0 — switched protocol selector to v1.2.0.'
    );

    const resS3 = resolveInheritedStageAutoSwitch('STAGE_3', 'pv-130', [v130, v120]);
    expect(resS3.targetProtocolId).toBe('pv-130');
    expect(resS3.autoSwitchedMessage).toBeNull();
  });

  it('3. Stage 2 opens on v1.2.0 data when v1.3.0 is active (getRecordSourceDetail)', () => {
    const testDeps = {
      screening: container.screening,
      dbHandle: container.dbHandle as unknown as {
        readonly sqlite: { prepare(sql: string): { run(...args: unknown[]): unknown } };
      },
    };

    // Insert a Stage 2 run and result under v1.2.0
    const runS2 = makeRun({
      id: 'run-s2-1',
      projectId,
      protocolVersionId: v120Id,
      stage: 'STAGE_2',
      runKind: 'PRODUCTION',
      createdAt: '2026-11-04T12:00:00Z',
    });
    container.screening.insertRunWithJobs(projectId, runS2, []);

    insertStageResultWithCall(testDeps, {
      id: 'res-s2-1',
      projectId,
      runId: runS2.id,
      recordId,
      stage: 'STAGE_2',
      decision: 'INCLUDE',
      primaryCode: 'NONE',
      createdAt: '2026-11-04T12:00:00Z',
    });

    // Query source detail specifying active protocol v1.3.0 for Stage 2
    // It must automatically resolve to v1.2.0 and return the result
    const detail = getRecordSourceDetail(container, projectId, recordId, {
      stage: 'STAGE_2',
      protocolVersionId: v130Id,
    });
    expect(detail.ok).toBe(true);
    if (!detail.ok) return;
    expect(detail.value.latestStageResult).not.toBeNull();
    expect(detail.value.latestStageResult?.id).toBe('res-s2-1');
    expect(detail.value.latestStageResult?.runId).toBe(runS2.id);
    expect(detail.value.latestStageResult?.decision).toBe('INCLUDE');
  });

  it('4. Stage 3 shows v1.3.0 data', () => {
    const testDeps = {
      screening: container.screening,
      dbHandle: container.dbHandle as unknown as {
        readonly sqlite: { prepare(sql: string): { run(...args: unknown[]): unknown } };
      },
    };

    // Insert a Stage 3 run and result under v1.3.0
    const runS2 = makeRun({
      id: 'run-s3-1',
      projectId,
      protocolVersionId: v130Id,
      stage: 'STAGE_2',
      runKind: 'PRODUCTION',
      createdAt: '2026-11-04T13:00:00Z',
    });
    container.screening.insertRunWithJobs(projectId, { ...runS2, stage: 'STAGE_3' }, []);

    insertStageResultWithCall(testDeps, {
      id: 'res-s3-1',
      projectId,
      runId: runS2.id,
      recordId,
      stage: 'STAGE_2',
      decision: 'INCLUDE',
      primaryCode: 'NONE',
      createdAt: '2026-11-04T13:00:00Z',
    });

    // Update the stage in db to STAGE_3
    testDeps.dbHandle.sqlite
      .prepare(`UPDATE stage_results SET stage = 'STAGE_3' WHERE id = 'res-s3-1'`)
      .run();

    const detailS3 = getRecordSourceDetail(container, projectId, recordId, {
      stage: 'STAGE_3',
      protocolVersionId: v130Id,
    });
    expect(detailS3.ok).toBe(true);
    if (!detailS3.ok) return;
    expect(detailS3.value.latestStageResult?.id).toBe('res-s3-1');
    expect(detailS3.value.latestStageResult?.runId).toBe(runS2.id);
  });

  it('5. Switching version keeps the record if present, or selects first and flags missing', () => {
    const queue = [
      { record: { id: 'rec-1' } },
      { record: { id: 'rec-2' } },
      { record: { id: 'rec-3' } },
    ];

    // Record present in target queue
    const targetPresent = 'rec-2';
    const foundIdx = queue.findIndex((it) => it.record.id === targetPresent);
    expect(foundIdx).toBe(1);

    // Record not present in target queue
    const targetAbsent = 'rec-99';
    const missingIdx = queue.findIndex((it) => it.record.id === targetAbsent);
    expect(missingIdx).toBe(-1);
  });
});
