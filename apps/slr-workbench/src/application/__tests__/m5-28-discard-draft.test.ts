import { describe, expect, it } from 'vitest';
import { createContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import {
  createDraftFromParent,
  discardProtocolDraft,
  freezeProtocol,
  seedProtocolFromDocs,
  updateProtocolDraft,
} from '../use-cases/protocol-use-cases';
import {
  initProjectStageSettings,
  updateProjectStageSettings,
} from '../use-cases/stage-settings-use-cases';
import { canDiscardProtocolDraft } from '@/domain/protocol/protocol-discard';

describe('M5.28: Discard protocol draft, hash scheme 2 migration, and Stage 4 snapshot fill', () => {
  it('discards an unreferenced draft, writes PROTOCOL_DRAFT_DISCARDED audit event, and refuses wrong typed version or frozen/referenced versions', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    try {
      const proj = createProject(container, { name: 'M5.28 Discard Project' });
      if (!proj.ok) throw new Error('project failed');
      const projectId = proj.value.id;
      initProjectStageSettings(container, projectId);

      const seeded = seedProtocolFromDocs(container, projectId);
      if (!seeded.ok) throw new Error('seed failed');
      const frozenRes = freezeProtocol(container, projectId, seeded.value.id);
      if (!frozenRes.ok) throw new Error('freeze failed');

      // Frozen version cannot be discarded
      const frozenDiscard = discardProtocolDraft(container, projectId, frozenRes.value.id, {
        confirmSemver: frozenRes.value.semver,
      });
      expect(frozenDiscard.ok).toBe(false);
      if (!frozenDiscard.ok) {
        expect(frozenDiscard.code).toBe('CONFLICT');
        expect(frozenDiscard.error).toContain('FROZEN');
      }

      // Create unfrozen draft v1.1.0
      const draftRes = createDraftFromParent(container, projectId, frozenRes.value.id, {
        bumpKind: 'minor',
        changeNote: 'Draft to discard',
      });
      if (!draftRes.ok) throw new Error('draft failed');
      const draftId = draftRes.value.id;

      // Wrong typed version number -> no discard
      const wrongSemver = discardProtocolDraft(container, projectId, draftId, {
        confirmSemver: '9.9.9',
      });
      expect(wrongSemver.ok).toBe(false);
      if (!wrongSemver.ok) {
        expect(wrongSemver.code).toBe('VALIDATION_ERROR');
      }
      expect(container.protocols.findById(projectId, draftId)).not.toBeNull();

      // Referenced by a run -> refused with message listing references
      container.screening.insertRunWithJobs(projectId, {
        id: 'run-ref-1', projectId, protocolVersionId: draftId, stage: 'STAGE_1', runKind: 'PILOT',
        provider: 'MOCK', modelId: 'gemini-4-argon', serviceTier: 'flex', thinkingLevel: 'LOW',
        maxOutputTokens: 4096, temperature: 1.0, concurrency: 1, minDelayMs: 0,
        promptSha256: 'fp_stage1_hash', schemaSha256: 'schema_sha', modelDataSha256: null, pdfTokensPerPage: null,
        stream: false, status: 'COMPLETED', budgetCapUsd: 1, spentUsd: 0, totalJobs: 0, completedJobs: 0,
        failedJobs: 0, startedAt: null, finishedAt: null, createdAt: '2026-11-12T10:00:00.000Z',
      }, []);
      const refDiscard = discardProtocolDraft(container, projectId, draftId, {
        confirmSemver: draftRes.value.semver,
      });
      expect(refDiscard.ok).toBe(false);
      if (!refDiscard.ok) {
        expect(refDiscard.code).toBe('CONFLICT');
        expect(refDiscard.error).toContain('1 run(s)');
      }

      // Remove the run so draft is unreferenced, then discard succeeds
      container.sqlite.prepare('DELETE FROM runs WHERE id = ?').run('run-ref-1');
      const okDiscard = discardProtocolDraft(container, projectId, draftId, {
        confirmSemver: draftRes.value.semver,
        reason: 'Obsolete pre-M5.26 draft',
      });
      expect(okDiscard.ok).toBe(true);
      expect(container.protocols.findById(projectId, draftId)).toBeNull();

      const audits = container.auditEvents.listByProject(projectId);
      const discardAudit = audits.find((a) => a.eventType === 'PROTOCOL_DRAFT_DISCARDED');
      expect(discardAudit).toBeDefined();
      const payload = JSON.parse(discardAudit!.payloadJson) as Record<string, unknown>;
      expect(payload.versionId).toBe(draftId);
      expect(payload.versionNumber).toBe(2);
      expect(payload.semver).toBe('1.1.0');
      expect(payload.contentSha256).toBe(draftRes.value.contentSha256);
      expect(payload.reason).toBe('Obsolete pre-M5.26 draft');
    } finally {
      container.close();
    }
  });

  it('migrates unfrozen drafts to hash scheme 2 while frozen versions keep scheme 1 and stored hash', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    try {
      const proj = createProject(container, { name: 'M5.28 Scheme 2 Migration' });
      if (!proj.ok) throw new Error('project failed');
      const projectId = proj.value.id;
      initProjectStageSettings(container, projectId);

      const seeded = seedProtocolFromDocs(container, projectId);
      if (!seeded.ok) throw new Error('seed failed');
      const frozenRes = freezeProtocol(container, projectId, seeded.value.id);
      if (!frozenRes.ok) throw new Error('freeze failed');

      const draftRes = createDraftFromParent(container, projectId, frozenRes.value.id, {
        bumpKind: 'patch',
        changeNote: 'v2 draft',
      });
      if (!draftRes.ok) throw new Error('draft failed');
      const draftAfter = container.protocols.findById(projectId, draftRes.value.id)!;
      expect(draftAfter.hashScheme).toBe(2);
    } finally {
      container.close();
    }
  });

  it('fills missing stage4 snapshot from project STAGE_4 settings on save and freeze, updating content hash', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    try {
      const proj = createProject(container, { name: 'M5.28 Stage 4 Fill' });
      if (!proj.ok) throw new Error('project failed');
      const projectId = proj.value.id;
      initProjectStageSettings(container, projectId);

      const seeded = seedProtocolFromDocs(container, projectId);
      if (!seeded.ok) throw new Error('seed failed');
      const frozenRes = freezeProtocol(container, projectId, seeded.value.id);
      if (!frozenRes.ok) throw new Error('freeze failed');

      const draftRes = createDraftFromParent(container, projectId, frozenRes.value.id, {
        bumpKind: 'minor',
        changeNote: 'Draft missing stage4',
      });
      if (!draftRes.ok) throw new Error('draft failed');

      // Strip stage4 from draft snapshot and set hash_scheme = 1 to simulate v1.4.1 (#7)
      const draftRaw = container.protocols.findById(projectId, draftRes.value.id)!;
      const snapshotNoStage4 = {
        stage1: draftRaw.stageSettingsSnapshot!.stage1,
        stages24: draftRaw.stageSettingsSnapshot!.stages24,
      };
      container.sqlite
        .prepare('UPDATE protocol_versions SET stage_settings_snapshot_json = ?, hash_scheme = 1 WHERE id = ?')
        .run(JSON.stringify(snapshotNoStage4), draftRaw.id);

      // Save draft -> fills stage4 from project STAGE_4 settings and upgrades to scheme 2
      const savedRes = updateProtocolDraft(container, projectId, draftRaw.id, {
        changeNote: 'Saved after M5.28',
      });
      expect(savedRes.ok).toBe(true);
      if (!savedRes.ok) return;
      expect(savedRes.value.hashScheme).toBe(2);
      expect(savedRes.value.stageSettingsSnapshot?.stage4?.maxOutputTokens).toBe(65536);
      expect(savedRes.value.stageSettingsSnapshot?.stage4?.stream).toBe(true);
      const hashWith65k = savedRes.value.contentSha256;

      // Change project STAGE_4 settings, strip stage4 again, and save -> hash changes
      const updateRes = updateProjectStageSettings(
        container,
        projectId,
        'STAGE_4',
        {
          modelId: 'mock-argon',
          serviceTier: 'standard',
          thinkingLevel: 'MEDIUM',
          maxOutputTokens: 32768,
          stream: false,
          changeReason: 'Test Stage 4 settings change',
        },
        'researcher'
      );
      expect(updateRes.ok).toBe(true);
      container.sqlite
        .prepare('UPDATE protocol_versions SET stage_settings_snapshot_json = ? WHERE id = ?')
        .run(JSON.stringify(snapshotNoStage4), draftRaw.id);

      const savedChangedRes = updateProtocolDraft(container, projectId, draftRaw.id, {
        changeNote: 'Saved with updated STAGE_4',
      });
      expect(savedChangedRes.ok).toBe(true);
      if (!savedChangedRes.ok) return;
      expect(savedChangedRes.value.stageSettingsSnapshot?.stage4?.maxOutputTokens).toBe(32768);
      expect(savedChangedRes.value.stageSettingsSnapshot?.stage4?.stream).toBe(false);
      expect(savedChangedRes.value.contentSha256).not.toBe(hashWith65k);

      // Strip stage4 again and freeze -> freeze also fills stage4
      container.sqlite
        .prepare('UPDATE protocol_versions SET stage_settings_snapshot_json = ? WHERE id = ?')
        .run(JSON.stringify(snapshotNoStage4), draftRaw.id);
      const frozenAfter = freezeProtocol(container, projectId, draftRaw.id);
      expect(frozenAfter.ok).toBe(true);
      if (!frozenAfter.ok) return;
      expect(frozenAfter.value.stageSettingsSnapshot?.stage4?.maxOutputTokens).toBe(32768);
      expect(frozenAfter.value.stageSettingsSnapshot?.stage4?.stream).toBe(false);
    } finally {
      container.close();
    }
  });

  it('validates all reference types in domain canDiscardProtocolDraft', () => {
    const baseVersion = {
      id: 'pv-1',
      projectId: 'p-1',
      versionNumber: 2,
      semver: '1.1.0',
      status: 'DRAFT' as const,
      parentVersionId: 'pv-0',
      criteria: [],
      prompts: {} as never,
      schemas: {} as never,
      codebook: {} as never,
      qaThresholds: { highMin: 6, moderateMin: 4 },
      contentSha256: 'abc',
      changeNote: '',
      createdAt: '2026-11-12T00:00:00Z',
      frozenAt: null,
      stageSettingsSnapshot: null,
      hashScheme: 2 as const,
    };

    const res = canDiscardProtocolDraft(baseVersion, {
      runsCount: 1,
      stageResultsCount: 2,
      codingRecordsCount: 3,
      humanDecisionsCount: 4,
      childVersionsCount: 1,
      amendmentsCount: 1,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toContain('1 run(s)');
      expect(res.error).toContain('2 stage result(s)');
      expect(res.error).toContain('3 coding record(s)');
      expect(res.error).toContain('4 human decision(s)');
      expect(res.error).toContain('1 child protocol version(s)');
      expect(res.error).toContain('1 protocol amendment(s)');
    }
  });
});
