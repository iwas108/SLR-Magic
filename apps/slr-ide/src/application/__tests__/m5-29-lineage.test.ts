import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createDraftFromParent, freezeProtocol, updateProtocolDraft } from '../use-cases/protocol-use-cases';
import { getPreFreezeSummary, resolveStageSourceVersion } from '../use-cases/protocol-lineage-use-cases';
import { diffFindsChangesForStage, diffProtocolVersions } from '@/domain/protocol/protocol-diff';
import { getStageSources } from '@/infra/repositories/reporting-queries';
import { previewStage1Run } from '../use-cases/run-preview-use-cases';
import { buildFastScheme1ToScheme2Project, buildScheme1ToScheme2Project, unwrap, yieldTick } from './m5-29-setup';

describe('M5.29 Part 1 - Lineage Across Hash Schemes', () => {
  let tempDir: string;
  let container: AppContainer;
  let prevPdfRoot: string | undefined;

  beforeEach(async () => {
    prevPdfRoot = process.env.SLR_PDF_ROOT;
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m529-p1-'));
    process.env.SLR_PDF_ROOT = path.join(tempDir, 'pdfs');
    container = await createContainer({ dbPath: path.join(tempDir, 'test.db'), backupDir: path.join(tempDir, 'backups') });
  });

  afterEach(() => {
    container?.close();
    if (prevPdfRoot === undefined) delete process.env.SLR_PDF_ROOT;
    else process.env.SLR_PDF_ROOT = prevPdfRoot;
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('computes scheme-independent inheritance, resolves Stage 1-3 ancestors across schemes, blocks inherited Stage 3, preserves stored columns', async () => {
    const { project, v130, v140, d141 } = await buildScheme1ToScheme2Project(container);

    const preFreeze = getPreFreezeSummary(container.protocols, project.id, d141.id);
    expect(preFreeze).not.toBeNull();
    if (preFreeze) {
      expect(preFreeze.stages.find((s) => s.stage === 'STAGE_1')?.status).toBe('inherited');
      expect(preFreeze.stages.find((s) => s.stage === 'STAGE_2')?.status).toBe('inherited');
      expect(preFreeze.stages.find((s) => s.stage === 'STAGE_3')?.status).toBe('inherited');
      expect(preFreeze.stages.find((s) => s.stage === 'STAGE_4')?.status).toBe('own');
      expect(preFreeze.stages.every((s) => !s.warning)).toBe(true);
    }

    const v141 = unwrap(freezeProtocol(container, project.id, d141.id));
    expect(v141.hashScheme).toBe(2);
    expect(v140.hashScheme).toBe(1);

    const beforeRow140 = container.sqlite
      .prepare('SELECT content_sha256, hash_scheme, stage_fingerprints_json FROM protocol_versions WHERE id = ?')
      .get(v140.id) as { content_sha256: string; hash_scheme: number; stage_fingerprints_json: string };
    const beforeRow141 = container.sqlite
      .prepare('SELECT content_sha256, hash_scheme, stage_fingerprints_json FROM protocol_versions WHERE id = ?')
      .get(v141.id) as { content_sha256: string; hash_scheme: number; stage_fingerprints_json: string };

    const list = container.protocols.listByProject(project.id);
    const readV141 = list.find((p) => p.id === v141.id)!;
    expect(readV141.stageInheritance?.STAGE_1.status).toBe('inherited');
    expect(readV141.stageInheritance?.STAGE_1.sourceVersionId).toBe(v140.id);
    expect(readV141.stageInheritance?.STAGE_2.status).toBe('inherited');
    expect(readV141.stageInheritance?.STAGE_2.sourceVersionId).toBe(v140.id);
    expect(readV141.stageInheritance?.STAGE_3.status).toBe('inherited');
    expect(readV141.stageInheritance?.STAGE_3.sourceVersionId).toBe(v130.id);
    expect(readV141.stageInheritance?.STAGE_3.sourceSemver).toBe('1.3.0');
    expect(readV141.stageInheritance?.STAGE_4.status).toBe('own');

    const s3Src = resolveStageSourceVersion(container.protocols, project.id, v141.id, 'STAGE_3');
    expect(s3Src.isInherited).toBe(true);
    expect(s3Src.sourceVersionId).toBe(v130.id);
    expect(s3Src.sourceSemver).toBe('1.3.0');

    const prismaSources = getStageSources(container.sqlite, undefined, project.id, v141.id);
    expect(prismaSources.s1).toBe(v140.id);
    expect(prismaSources.s2).toBe(v140.id);
    expect(prismaSources.s3).toBe(v130.id);
    expect(prismaSources.s3Semver).toBe('1.3.0');

    const diff = diffProtocolVersions(v140, v141);
    expect(diffFindsChangesForStage(diff, 'STAGE_1')).toBe(false);
    expect(diffFindsChangesForStage(diff, 'STAGE_2')).toBe(false);
    expect(diffFindsChangesForStage(diff, 'STAGE_3')).toBe(false);
    expect(diffFindsChangesForStage(diff, 'STAGE_4')).toBe(true);

    const s3Preview = previewStage1Run(container, project.id, {
      stage: 'STAGE_3',
      protocolVersionId: v141.id,
      provider: 'MOCK',
      modelId: 'mock-stage3',
      targetScope: 'ALL_UNSCREENED',
    });
    expect(s3Preview.ok).toBe(false);
    if (!s3Preview.ok) {
      expect(s3Preview.error).toContain('Stage 3 is inherited from v1.3.0');
    }

    expect(container.sqlite.prepare('SELECT content_sha256, hash_scheme, stage_fingerprints_json FROM protocol_versions WHERE id = ?').get(v140.id)).toEqual(beforeRow140);
    expect(container.sqlite.prepare('SELECT content_sha256, hash_scheme, stage_fingerprints_json FROM protocol_versions WHERE id = ?').get(v141.id)).toEqual(beforeRow141);
  }, 120_000);

  it('recomputes Stage 2/3/4 inheritance across scheme 2 amendments (settings-only v1.5.0 -> prompt-only v1.6.0)', async () => {
    const { project, d141 } = await buildFastScheme1ToScheme2Project(container);
    const v141 = unwrap(freezeProtocol(container, project.id, d141.id));
    await yieldTick();

    const d150 = unwrap(createDraftFromParent(container, project.id, v141.id, { bumpKind: 'minor', changeNote: 'Change only S2-3 settings' }));
    const editedSnap = {
      ...d150.stageSettingsSnapshot!,
      stages24: { ...d150.stageSettingsSnapshot!.stages24, maxOutputTokens: 20480 },
    };
    unwrap(updateProtocolDraft(container, project.id, d150.id, { stageSettingsSnapshot: editedSnap }));
    const v150 = unwrap(freezeProtocol(container, project.id, d150.id));
    await yieldTick();
    expect(v150.stageInheritance?.STAGE_1.status).toBe('inherited');
    expect(v150.stageInheritance?.STAGE_2.status).toBe('own');
    expect(v150.stageInheritance?.STAGE_3.status).toBe('own');
    expect(v150.stageInheritance?.STAGE_4.status).toBe('inherited');

    const d160 = unwrap(createDraftFromParent(container, project.id, v150.id, { bumpKind: 'minor', changeNote: 'Change only S2 prompt' }));
    unwrap(updateProtocolDraft(container, project.id, d160.id, {
      prompts: {
        ...d160.prompts,
        stage2: { ...d160.prompts.stage2, userPrompt: `${d160.prompts.stage2.userPrompt}\n# v1.6.0` },
      },
    }));
    const v160 = unwrap(freezeProtocol(container, project.id, d160.id));
    expect(v160.stageInheritance?.STAGE_1.status).toBe('inherited');
    expect(v160.stageInheritance?.STAGE_2.status).toBe('own');
    expect(v160.stageInheritance?.STAGE_3.status).toBe('inherited');
    expect(v160.stageInheritance?.STAGE_4.status).toBe('inherited');
  }, 120_000);
});
