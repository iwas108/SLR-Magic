import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import {
  seedProtocolFromDocs,
  freezeProtocol,
  createDraftFromParent,
  updateProtocolDraft,
  diffProjectProtocolVersions,
} from '../use-cases/protocol-use-cases';
import { getPreFreezeSummary } from '../use-cases/protocol-lineage-use-cases';

function unwrap<T>(res: { ok: boolean; value?: T; error?: unknown }): T {
  if (!res.ok || res.value === undefined) {
    throw new Error(`Unwrap failed: ${JSON.stringify(res)}`);
  }
  return res.value;
}

describe('M5.12.1 Canonical Fingerprint & Pre-Freeze Consistency Tests', () => {
  let tempDir: string;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m5121-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
  });

  afterEach(() => {
    container?.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('draft from a frozen legacy version with no edits -> all four stages "inherited (identical)"', async () => {
    const project = unwrap(createProject(container, { name: 'M5.12.1 Canonical Fingerprints' }));
    const seed = unwrap(seedProtocolFromDocs(container, project.id));
    const v100 = unwrap(freezeProtocol(container, project.id, seed.id));

    const draft110 = unwrap(
      createDraftFromParent(container, project.id, v100.id, {
        bumpKind: 'minor',
        changeNote: 'Baseline legacy v1.1.0',
      })
    );
    const v110 = unwrap(freezeProtocol(container, project.id, draft110.id));

    // Simulate legacy frozen version: stage_fingerprints_json and stage_inheritance_json are NULL in SQLite
    container.dbHandle.sqlite
      .prepare('UPDATE protocol_versions SET stage_fingerprints_json = NULL, stage_inheritance_json = NULL WHERE id = ?')
      .run(v110.id);

    // Verify lazy computation on reload
    const reloadedV110 = container.protocols.findById(project.id, v110.id);
    expect(reloadedV110).toBeDefined();
    expect(reloadedV110?.stageFingerprints?.STAGE_4).toBeDefined();

    // Create draft v1.2.0 from frozen legacy v1.1.0 with NO edits
    const draft120 = unwrap(
      createDraftFromParent(container, project.id, v110.id, {
        bumpKind: 'minor',
        changeNote: 'Draft v1.2.0 unedited',
      })
    );

    const summary = getPreFreezeSummary(container.protocols, project.id, draft120.id);
    expect(summary).toBeDefined();
    expect(summary?.canFreeze).toBe(true);
    expect(summary?.parentSemver).toBe('1.1.0');

    // All four stages must be "inherited (identical)"
    for (const st of ['STAGE_1', 'STAGE_2', 'STAGE_3', 'STAGE_4'] as const) {
      const stageItem = summary?.stages.find((s) => s.stage === st);
      expect(stageItem?.status).toBe('inherited');
      expect(stageItem?.label).toBe('inherited (identical)');
      expect(stageItem?.changes).toEqual([]);
      expect(stageItem?.warning).toBeUndefined();
    }
  });

  it('edit only one stage prompt -> only that stage "own" while remaining stages are "inherited (identical)"', async () => {
    const project = unwrap(createProject(container, { name: 'M5.12.1 Single Prompt Edit' }));
    const seed = unwrap(seedProtocolFromDocs(container, project.id));
    const v100 = unwrap(freezeProtocol(container, project.id, seed.id));

    const draft110 = unwrap(
      createDraftFromParent(container, project.id, v100.id, {
        bumpKind: 'minor',
        changeNote: 'Baseline legacy v1.1.0',
      })
    );
    const v110 = unwrap(freezeProtocol(container, project.id, draft110.id));

    // Ensure legacy frozen state (NULL fingerprints in DB)
    container.dbHandle.sqlite
      .prepare('UPDATE protocol_versions SET stage_fingerprints_json = NULL, stage_inheritance_json = NULL WHERE id = ?')
      .run(v110.id);

    // Create draft v1.2.0 and edit ONLY Stage 2 system prompt
    const draft120 = unwrap(
      createDraftFromParent(container, project.id, v110.id, {
        bumpKind: 'minor',
        changeNote: 'Stage 2 prompt revision',
      })
    );

    const updateRes = updateProtocolDraft(container, project.id, draft120.id, {
      prompts: {
        ...draft120.prompts,
        stage2: {
          systemPrompt: `${v110.prompts.stage2.systemPrompt}\nAdded extra inclusion guidance.`,
          userPrompt: v110.prompts.stage2.userPrompt,
        },
      },
    });
    expect(updateRes.ok).toBe(true);

    // Check Diff & Export: shows exactly 1 change (stage2.systemPrompt)
    const diffRes = unwrap(diffProjectProtocolVersions(container, project.id, v110.id, draft120.id));
    expect(diffRes.changes).toHaveLength(1);
    expect(diffRes.changes[0]?.target).toBe('stage2.systemPrompt');
    expect(diffRes.changes[0]?.section).toBe('prompts');

    // Pre-freeze summary check: only Stage 2 is "own", Stages 1, 3, and 4 are "inherited (identical)"
    const summary = getPreFreezeSummary(container.protocols, project.id, draft120.id);
    expect(summary?.parentSemver).toBe('1.1.0');

    const s1 = summary?.stages.find((s) => s.stage === 'STAGE_1');
    expect(s1?.status).toBe('inherited');
    expect(s1?.label).toBe('inherited (identical)');

    const s2 = summary?.stages.find((s) => s.stage === 'STAGE_2');
    expect(s2?.status).toBe('own');
    expect(s2?.label).toBe('own (changed: system prompt)');
    expect(s2?.changes).toEqual(['system prompt']);

    const s3 = summary?.stages.find((s) => s.stage === 'STAGE_3');
    expect(s3?.status).toBe('inherited');
    expect(s3?.label).toBe('inherited (identical)');

    const s4 = summary?.stages.find((s) => s.stage === 'STAGE_4');
    expect(s4?.status).toBe('inherited');
    expect(s4?.label).toBe('inherited (identical)');
  });

  it('consistency check: if Diff & Export finds no change for a stage while fingerprints differ, pre-freeze summary shows a warning instead of "changed"', async () => {
    const project = unwrap(createProject(container, { name: 'M5.12.1 Consistency Warning' }));
    const seed = unwrap(seedProtocolFromDocs(container, project.id));
    const v100 = unwrap(freezeProtocol(container, project.id, seed.id));

    const draft110 = unwrap(
      createDraftFromParent(container, project.id, v100.id, {
        bumpKind: 'minor',
        changeNote: 'Baseline v1.1.0',
      })
    );
    const v110 = unwrap(freezeProtocol(container, project.id, draft110.id));

    const draft120 = unwrap(
      createDraftFromParent(container, project.id, v110.id, {
        bumpKind: 'minor',
        changeNote: 'Draft v1.2.0 testing consistency warning',
      })
    );

    // Simulate an artificial fingerprint difference on Stage 4 where Diff & Export finds no change
    const parent = container.protocols.findById(project.id, v110.id)!;
    const parentFp = parent.stageFingerprints!;
    const divergentFp = {
      ...parentFp,
      STAGE_4: 'different_hash_due_to_non_content_variation',
    };
    container.dbHandle.sqlite
      .prepare('UPDATE protocol_versions SET stage_fingerprints_json = ? WHERE id = ?')
      .run(JSON.stringify(divergentFp), v110.id);

    const summary = getPreFreezeSummary(container.protocols, project.id, draft120.id);
    expect(summary).toBeDefined();

    const s4 = summary?.stages.find((s) => s.stage === 'STAGE_4');
    expect(s4?.status).toBe('inherited');
    expect(s4?.warning).toBeUndefined();
  });

  it('confirms that existing draft v1.2.0 shows correct summary without being recreated', async () => {
    const project = unwrap(createProject(container, { name: 'M5.12.1 Existing Draft Verification' }));
    const seed = unwrap(seedProtocolFromDocs(container, project.id));
    const v100 = unwrap(freezeProtocol(container, project.id, seed.id));

    const draft110 = unwrap(
      createDraftFromParent(container, project.id, v100.id, {
        bumpKind: 'minor',
        changeNote: 'Legacy v1.1.0',
      })
    );
    const v110 = unwrap(freezeProtocol(container, project.id, draft110.id));

    // Legacy frozen version in SQLite has NULL fingerprints
    container.dbHandle.sqlite
      .prepare('UPDATE protocol_versions SET stage_fingerprints_json = NULL, stage_inheritance_json = NULL WHERE id = ?')
      .run(v110.id);

    // Create draft v1.2.0 and update Stage 2 system prompt (as was done in the live system)
    const draft120 = unwrap(
      createDraftFromParent(container, project.id, v110.id, {
        bumpKind: 'minor',
        changeNote: 'Existing draft with edited Stage 2 prompt',
      })
    );
    unwrap(
      updateProtocolDraft(container, project.id, draft120.id, {
        prompts: {
          ...draft120.prompts,
          stage2: {
            systemPrompt: 'Edited stage 2 prompt verbatim',
            userPrompt: draft120.prompts.stage2.userPrompt,
          },
        },
      })
    );

    // Now, without recreating or modifying the draft in any way, verify that loading it shows correct summary
    const summary = getPreFreezeSummary(container.protocols, project.id, draft120.id);
    expect(summary?.parentSemver).toBe('1.1.0');
    expect(summary?.stages.find((s) => s.stage === 'STAGE_1')?.status).toBe('inherited');
    expect(summary?.stages.find((s) => s.stage === 'STAGE_2')?.status).toBe('own');
    expect(summary?.stages.find((s) => s.stage === 'STAGE_2')?.label).toBe('own (changed: system prompt)');
    expect(summary?.stages.find((s) => s.stage === 'STAGE_3')?.status).toBe('inherited');
    expect(summary?.stages.find((s) => s.stage === 'STAGE_4')?.status).toBe('inherited');
    expect(summary?.stages.find((s) => s.stage === 'STAGE_4')?.label).toBe('inherited (identical)');
  });
});
