import { describe, expect, it } from 'vitest';
import { createContainer } from '../../infra/container';
import { createProject, deleteProject, listProjectsWithSummary } from '../use-cases/project-use-cases';
import { createProtocolFromStarterTemplate } from '../use-cases/custom-protocol-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { exportSlrArchiveV2, importSlrArchiveV2 } from '../use-cases/archive-v2-use-cases';
import { updateProjectWorkflowConfig } from '../use-cases/project-workflow-use-cases';

describe('Stage 1: Projects Lifecycle, Cascade Delete & Empty-Workspace Import', () => {
  it('deleteProject purges project-scoped app_settings without affecting other projects', async () => {
    const c = await createContainer({ dbPath: ':memory:' });
    try {
      const p1 = createProject(c, { name: 'Project One', domainContext: 'biomedical_clinical' });
      const p2 = createProject(c, { name: 'Project Two', domainContext: 'cs_engineering' });
      expect(p1.ok && p2.ok).toBe(true);
      if (!p1.ok || !p2.ok) return;

      c.appSettings.set(`project.${p1.value.id}.workflow_config.v2`, { reviewType: 'SYSTEMATIC_REVIEW' }, c.clock.nowIso());
      c.appSettings.set(`snowball.pre_draw_blind_lock.${p1.value.id}`, { locked: true }, c.clock.nowIso());
      c.appSettings.set(`identification.dedupe_candidates.${p1.value.id}`, { candidates: [] }, c.clock.nowIso());
      c.appSettings.set(`project.${p2.value.id}.workflow_config.v2`, { reviewType: 'SCOPING_REVIEW' }, c.clock.nowIso());

      const del = deleteProject(c, { projectId: p1.value.id });
      expect(del.ok).toBe(true);

      expect(c.appSettings.get(`project.${p1.value.id}.workflow_config.v2`)).toBeNull();
      expect(c.appSettings.get(`snowball.pre_draw_blind_lock.${p1.value.id}`)).toBeNull();
      expect(c.appSettings.get(`identification.dedupe_candidates.${p1.value.id}`)).toBeNull();
      expect(c.appSettings.get<{ reviewType: string }>(`project.${p2.value.id}.workflow_config.v2`)?.reviewType).toBe('SCOPING_REVIEW');
    } finally {
      c.close();
    }
  });

  it('listProjectsWithSummary returns recordCount, activeProtocolSemver, status, and reviewType', async () => {
    const c = await createContainer({ dbPath: ':memory:' });
    try {
      const p = createProject(c, { name: 'Summary Project', domainContext: 'biomedical_clinical' });
      expect(p.ok).toBe(true);
      if (!p.ok) return;

      createProtocolFromStarterTemplate(c, p.value.id, { templateId: 'pico_clinical' });
      createManualRecord(c, p.value.id, { title: 'Clinical Trial A', year: '2025' });
      const wfRes = updateProjectWorkflowConfig(c, p.value.id, {
        reviewType: 'SYSTEMATIC_REVIEW',
        domainContext: 'biomedical_clinical',
        enabledStages: { stage1: true, stage2: true, stage3: true, stage4: true, snowballing: true },
        researchQuestions: [{ id: 'RQ1', text: 'What is efficacy?' }],
      });
      expect(wfRes.ok).toBe(true);

      const summaries = listProjectsWithSummary(c);
      expect(summaries).toHaveLength(1);
      expect(summaries[0]!.recordCount).toBe(1);
      expect(summaries[0]!.activeProtocolSemver).toBe('1.0.0');
      expect(summaries[0]!.activeProtocolStatus).toBe('DRAFT');
      expect(summaries[0]!.reviewType).toBe('SYSTEMATIC_REVIEW');
    } finally {
      c.close();
    }
  });

  it('imports .slr-archive v2.0 into an empty workspace with 0 pre-existing projects', async () => {
    const src = await createContainer({ dbPath: ':memory:' });
    const dst = await createContainer({ dbPath: ':memory:' });
    try {
      const p = createProject(src, { name: 'Exported Project' });
      expect(p.ok).toBe(true);
      if (!p.ok) return;
      createProtocolFromStarterTemplate(src, p.value.id, { templateId: 'blank_generic' });
      createManualRecord(src, p.value.id, { title: 'Archived Study', year: '2025' });

      const archive = exportSlrArchiveV2({ ...src, consistencyRuns: src.modelConsistencyRuns }, p.value.id);
      expect(archive.ok).toBe(true);
      if (!archive.ok) return;

      expect(dst.projects.listAll()).toHaveLength(0);
      const imported = importSlrArchiveV2({ ...dst, consistencyRuns: dst.modelConsistencyRuns }, archive.value);
      expect(imported.ok).toBe(true);
      if (imported.ok) {
        expect(dst.projects.listAll()).toHaveLength(1);
        expect(imported.value.importedRecords).toBe(1);
      }
    } finally {
      src.close();
      dst.close();
    }
  });
});
