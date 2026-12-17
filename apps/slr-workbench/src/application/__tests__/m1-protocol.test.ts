import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import {
  createProject,
  deleteProject,
} from '../use-cases/project-use-cases';
import {
  createAmendedProtocolDraft,
  createDraftFromDocs,
  createDraftFromParent,
  diffProjectProtocolVersions,
  exportProtocolPackage,
  freezeProtocol,
  listProtocolVersions,
  seedProtocolFromDocs,
  updateProtocolDraft,
} from '../use-cases/protocol-use-cases';

describe('M1 protocol management use cases and SQLite persistence', () => {
  let tempDir: string;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m1-test-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
  });

  afterEach(() => {
    container.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('seeds protocol v1.0.0 from docs/, edits draft, freezes, amends v1.1.0, diffs, exports, and cascades on project delete', () => {
    expect(listProtocolVersions(container, 'missing-proj').ok).toBe(false);
    expect(seedProtocolFromDocs(container, 'missing-proj').ok).toBe(false);

    const p1Res = createProject(container, {
      name: 'Edge DT Review',
      description: 'M1 test project',
    });
    expect(p1Res.ok).toBe(true);
    if (!p1Res.ok) return;
    const projectId = p1Res.value.id;

    const emptyList = listProtocolVersions(container, projectId);
    expect(emptyList.ok).toBe(true);
    if (emptyList.ok) {
      expect(emptyList.value.versions).toHaveLength(0);
    }

    const seedRes = seedProtocolFromDocs(container, projectId);
    expect(seedRes.ok).toBe(true);
    if (!seedRes.ok) return;
    const v1Draft = seedRes.value;
    expect(v1Draft.semver).toBe('1.0.0');
    expect(v1Draft.status).toBe('DRAFT');
    expect(v1Draft.versionNumber).toBe(1);
    expect(v1Draft.criteria).toHaveLength(9);
    expect(v1Draft.codebook.fields).toHaveLength(18);
    expect(v1Draft.contentSha256).toHaveLength(64);
    expect(v1Draft.renderedStage4SystemPrompt).toContain(
      'Unit of analysis: One study = one deployed system.'
    );

    const dupSeed = seedProtocolFromDocs(container, projectId);
    expect(dupSeed.ok).toBe(false);

    expect(
      updateProtocolDraft(container, projectId, 'missing-ver', {
        changeNote: 'Missing',
      }).ok
    ).toBe(false);

    expect(
      updateProtocolDraft(container, projectId, v1Draft.id, {
        semver: 'invalid-semver',
      }).ok
    ).toBe(false);

    const updatedRes = updateProtocolDraft(container, projectId, v1Draft.id, {
      changeNote: 'Refined QA thresholds before freeze',
      qaThresholds: { highMin: 6.5, moderateMin: 4.0 },
    });
    expect(updatedRes.ok).toBe(true);
    if (!updatedRes.ok) return;
    expect(updatedRes.value.qaThresholds.highMin).toBe(6.5);
    expect(updatedRes.value.contentSha256).not.toBe(v1Draft.contentSha256);

    expect(
      createAmendedProtocolDraft(container, projectId, v1Draft.id, {
        changeNote: '   ',
      }).ok
    ).toBe(false);

    expect(freezeProtocol(container, projectId, 'missing-ver').ok).toBe(false);

    const frozenRes = freezeProtocol(container, projectId, v1Draft.id);
    expect(frozenRes.ok).toBe(true);
    if (!frozenRes.ok) return;
    const v1Frozen = frozenRes.value;
    expect(v1Frozen.status).toBe('FROZEN');
    expect(v1Frozen.frozenAt).not.toBeNull();

    expect(freezeProtocol(container, projectId, v1Frozen.id).ok).toBe(false);
    const editFrozenRes = updateProtocolDraft(container, projectId, v1Frozen.id, {
      changeNote: 'Attempt edit frozen',
    });
    expect(editFrozenRes.ok).toBe(false);
    if (!editFrozenRes.ok) {
      expect(editFrozenRes.code).toBe('CONFLICT');
    }

    expect(
      createDraftFromParent(container, projectId, 'missing-parent', {
        changeNote: 'Missing parent',
      }).ok
    ).toBe(false);
    expect(
      createDraftFromParent(container, projectId, v1Frozen.id, {
        changeNote: '   ',
      }).ok
    ).toBe(false);

    const amendedRes = createDraftFromParent(
      container,
      projectId,
      v1Frozen.id,
      {
        bumpKind: 'minor',
        changeNote: 'Added AQUACULTURE code to domain field',
      }
    );
    expect(amendedRes.ok).toBe(true);
    if (!amendedRes.ok) return;
    const v2Draft = amendedRes.value;
    expect(v2Draft.semver).toBe('1.1.0');
    expect(v2Draft.versionNumber).toBe(2);
    expect(v2Draft.parentVersionId).toBe(v1Frozen.id);
    expect(createDraftFromParent(container, projectId, v1Frozen.id, { changeNote: 'Second draft' }).ok).toBe(false);

    const updatedFields = v2Draft.codebook.fields.map((f) =>
      f.id === 'domain'
        ? {
            ...f,
            codes: [
              ...(f.codes ?? []),
              {
                code: 'AQUACULTURE',
                label: 'Aquaculture',
                definition: 'Fish farming and recirculating aquaculture systems.',
              },
            ],
          }
        : f
    );
    const v2EditedRes = updateProtocolDraft(container, projectId, v2Draft.id, {
      codebook: { ...v2Draft.codebook, fields: updatedFields },
    });
    expect(v2EditedRes.ok).toBe(true);
    if (!v2EditedRes.ok) return;

    expect(
      diffProjectProtocolVersions(
        container,
        projectId,
        'missing-base',
        v2Draft.id
      ).ok
    ).toBe(false);
    expect(
      diffProjectProtocolVersions(
        container,
        projectId,
        v1Frozen.id,
        'missing-target'
      ).ok
    ).toBe(false);

    const diffRes = diffProjectProtocolVersions(
      container,
      projectId,
      v1Frozen.id,
      v2Draft.id
    );
    expect(diffRes.ok).toBe(true);
    if (diffRes.ok) {
      expect(diffRes.value.identical).toBe(false);
      expect(
        diffRes.value.changes.some(
          (c) => c.target === 'domain' && c.summary.includes('AQUACULTURE')
        )
      ).toBe(true);
    }

    expect(
      exportProtocolPackage(container, projectId, 'missing-id', 'json').ok
    ).toBe(false);
    const expJson = exportProtocolPackage(
      container,
      projectId,
      v1Frozen.id,
      'json'
    );
    expect(expJson.ok).toBe(true);
    if (expJson.ok) {
      expect(expJson.value.filename).toBe('protocol-v1.0.0-frozen.json');
    }
    const expMd = exportProtocolPackage(
      container,
      projectId,
      v1Frozen.id,
      'markdown'
    );
    expect(expMd.ok).toBe(true);
    const expCsv = exportProtocolPackage(
      container,
      projectId,
      v1Frozen.id,
      'codebook_csv'
    );
    expect(expCsv.ok).toBe(true);
    const expCbMd = exportProtocolPackage(
      container,
      projectId,
      v1Frozen.id,
      'codebook_md'
    );
    expect(expCbMd.ok).toBe(true);

    const listed = listProtocolVersions(container, projectId);
    expect(listed.ok && listed.value.versions.length).toBe(2);

    const delRes = deleteProject(container, { projectId });
    expect(delRes.ok).toBe(true);
    expect(container.protocols.listByProject(projectId)).toHaveLength(0);
  });

  it('manages draft actions, superseding, semver preservation, and diff against docs (M4.1.9)', () => {
    const pRes = createProject(container, { name: 'Draft Lifecycle Project', description: 'Testing M4.1.9 draft lifecycle' });
    expect(pRes.ok).toBe(true);
    if (!pRes.ok) return;
    const project = pRes.value;

    const seedRes = seedProtocolFromDocs(container, project.id);
    expect(seedRes.ok).toBe(true);
    if (!seedRes.ok) return;
    const v1Draft = seedRes.value;

    // Loading from docs shows the diff
    const diffRes = diffProjectProtocolVersions(container, project.id, v1Draft.id, 'docs');
    expect(diffRes.ok).toBe(true);

    // Create draft from parent: copy is identical apart from id, number, parent, note
    const copyRes = createDraftFromParent(container, project.id, v1Draft.id, {
      changeNote: 'New draft copying v1',
    });
    expect(copyRes.ok).toBe(true);
    if (!copyRes.ok) return;
    const v2Draft = copyRes.value;

    // Draft from draft keeps 1.0.0
    expect(v2Draft.semver).toBe('1.0.0');
    expect(v2Draft.versionNumber).toBe(2);
    expect(v2Draft.parentVersionId).toBe(v1Draft.id);
    expect(v2Draft.status).toBe('DRAFT');
    expect(v2Draft.contentSha256).toBe(v1Draft.contentSha256);

    // Parent is SUPERSEDED
    const parentRow = container.protocols.findById(project.id, v1Draft.id);
    expect(parentRow?.status).toBe('SUPERSEDED');

    // Freezing a superseded version is refused
    const freezeSuperseded = freezeProtocol(container, project.id, v1Draft.id);
    expect(freezeSuperseded.ok).toBe(false);
    if (!freezeSuperseded.ok) {
      expect(freezeSuperseded.error).toContain('SUPERSEDED');
    }

    // Creating draft from superseded parent is refused
    expect(createDraftFromParent(container, project.id, v1Draft.id, { changeNote: 'Cannot amend superseded' }).ok).toBe(false);

    // Creating draft from docs supersedes v2Draft
    const docsDraft = createDraftFromDocs(container, project.id, v2Draft.id, { changeNote: 'From docs' });
    expect(docsDraft.ok).toBe(true);
    expect(container.protocols.findById(project.id, v2Draft.id)?.status).toBe('SUPERSEDED');

    // Only one open draft per project
    const all = container.protocols.listByProject(project.id);
    expect(all).toHaveLength(3);
    expect(all.filter((v) => v.status === 'DRAFT')).toHaveLength(1);
  });
});
