import { describe, expect, it } from 'vitest';
import { createContainer } from '@/infra/container';
import { createProject, deleteProject, listProjects } from '../use-cases/project-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { listProjectRecords } from '../use-cases/dedupe-and-records-use-cases';
import { attachManualFullText } from '../use-cases/fulltext-use-cases';
import { createSimpleTestPdf } from './fixtures/m4-pdf-fixtures';

describe('WP-005 Multi-project isolation & atomic delete across slr.db and slr_texts.db', () => {
  it('isolates records/texts across projects and cleans up both DBs on deleteProject', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    try {
      const pA = createProject(container, {
        name: 'Sepsis Biomarkers SLR',
        domainContext: 'biomedical_clinical',
        hostingMode: 'loopback',
      });
      const pB = createProject(container, {
        name: 'Soil Carbon Modeling SLR',
        domainContext: 'environmental_agriculture',
        hostingMode: 'lan',
      });
      expect(pA.ok && pB.ok).toBe(true);
      if (!pA.ok || !pB.ok) return;

      const recA = createManualRecord(container, pA.value.id, {
        title: 'Procalcitonin in ICU Sepsis',
        authors: 'Alpha, A.',
        year: '2025',
      });
      const recB = createManualRecord(container, pB.value.id, {
        title: 'Biochar Soil Carbon Flux',
        authors: 'Beta, B.',
        year: '2025',
      });
      expect(recA.ok && recB.ok).toBe(true);
      if (!recA.ok || !recB.ok || !recA.value.recordId || !recB.value.recordId) return;

      await attachManualFullText(container, pA.value.id, {
        recordId: recA.value.recordId,
        fileName: 'sepsis.pdf',
        rawContent: await createSimpleTestPdf('Procalcitonin in ICU Sepsis', 'Clinical sepsis biomarkers.'),
      });
      await attachManualFullText(container, pB.value.id, {
        recordId: recB.value.recordId,
        fileName: 'soil.pdf',
        rawContent: await createSimpleTestPdf('Biochar Soil Carbon Flux', 'Soil organic carbon flux.'),
      });

      const listA = listProjectRecords(container, pA.value.id);
      const listB = listProjectRecords(container, pB.value.id);
      expect(listA.ok && listA.value.records.map((r) => r.title)).toEqual([
        'Procalcitonin in ICU Sepsis',
      ]);
      expect(listB.ok && listB.value.records.map((r) => r.title)).toEqual([
        'Biochar Soil Carbon Flux',
      ]);

      expect(container.fulltexts.listAllFileTexts(pA.value.id).length).toBeGreaterThan(0);
      expect(container.fulltexts.listAllFileTexts(pB.value.id).length).toBeGreaterThan(0);

      const del = deleteProject(container, { projectId: pA.value.id });
      expect(del.ok).toBe(true);

      expect(listProjects(container).map((p) => p.id)).toEqual([pB.value.id]);
      expect(container.fulltexts.listAllFileTexts(pA.value.id)).toHaveLength(0);
      expect(container.fulltexts.listAllFileTexts(pB.value.id).length).toBeGreaterThan(0);
    } finally {
      container.close();
    }
  });
});
