import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import {
  getIdentificationOverview,
  getRecordDetail,
  listProjectRecords,
  resolveDuplicatePair,
} from '../use-cases/dedupe-and-records-use-cases';
import {
  createManualRecord,
  toggleRecordTag,
} from '../use-cases/manual-and-v1-import-use-cases';
import { createProject } from '../use-cases/project-use-cases';
import {
  createSearchEntry,
  exportSearchLogCsv,
  importBatchToProject,
  previewImportFile,
} from '../use-cases/search-and-import-use-cases';

describe('M2 identification, import, deduplication, and records use cases', () => {
  let tempDir: string;
  let container: AppContainer;
  let projectId: string;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m2-test-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
    const projRes = createProject(container, {
      name: 'M2 Identification Test Project',
      description: 'Testing C2-C5',
    });
    if (!projRes.ok) {
      throw new Error('Failed to create test project');
    }
    projectId = projRes.value.id;
  });

  afterEach(() => {
    container.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('creates search log entries, previews and imports CSV/RIS/BibTeX batches, deduplicates, resolves fuzzy pairs, and reconciles PRISMA', () => {
    expect(
      createSearchEntry(container, 'missing', {
        sourceDb: 'Scopus',
        searchArm: 'S1',
        searchDate: '2026-10-17',
      }).ok
    ).toBe(false);
    expect(
      createSearchEntry(container, projectId, {
        sourceDb: 'Scopus',
        searchArm: 'S1',
        searchDate: '   ',
      }).ok
    ).toBe(false);

    const s1ScopusRes = createSearchEntry(container, projectId, {
      sourceDb: 'Scopus',
      searchArm: 'S1',
      platformInterface: 'Elsevier Scopus Web',
      searchDate: '2026-10-17',
      searchString: 'TITLE-ABS-KEY("digital twin" AND agriculture)',
      filters: 'PUBYEAR > 2018',
      hitsReported: 3,
      notes: 'Primary S1 Scopus search',
    });
    expect(s1ScopusRes.ok).toBe(true);
    if (!s1ScopusRes.ok) return;
    expect(s1ScopusRes.value.prismaColumn).toBe('DATABASES');

    const s1IeeeRes = createSearchEntry(container, projectId, {
      sourceDb: 'IEEE Xplore',
      searchArm: 'S1',
      platformInterface: 'IEEE Xplore Command Search',
      searchDate: '2026-10-17',
      hitsReported: 2,
    });
    expect(s1IeeeRes.ok).toBe(true);
    if (!s1IeeeRes.ok) return;

    const backwardRes = createSearchEntry(container, projectId, {
      sourceDb: 'Citation chasing',
      searchArm: 'BACKWARD_CITATION',
      searchDate: '2026-10-17',
      hitsReported: 1,
    });
    expect(backwardRes.ok).toBe(true);
    if (!backwardRes.ok) return;
    expect(backwardRes.value.prismaColumn).toBe('OTHER_METHODS');

    const scopusCsv = [
      'Authors,Title,Year,Source title,DOI,Abstract,Author Keywords,Index Keywords,Document Type,EID,Cited by',
      '"Alpha, A.","Edge Digital Twin for Autonomous Barn Ventilation Systems",2024,"Comp. Elec. Ag.","10.1016/j.compag.2024.01","","ventilation","","Article","2-s2.0-111","5"',
      '"Beta, B.","Edge Digital Twin for Autonomous Livestock Barn Ventilation Systems",2024,"Smart Ag","","Detailed abstract on barn ventilation.","","","Article","2-s2.0-222","3"',
      '"Gamma, G.","","","","","Missing title row","","","Article","",""',
    ].join('\n');

    const previewCsv = previewImportFile(container, projectId, {
      fileName: 'scopus-s1.csv',
      fileContent: scopusCsv,
    });
    expect(previewCsv.ok).toBe(true);
    if (previewCsv.ok) {
      expect(previewCsv.value.detectedFormat).toBe('SCOPUS_CSV');
      expect(previewCsv.value.totalRows).toBe(3);
      expect(previewCsv.value.duplicateBatches).toHaveLength(0);
    }

    const removedCsv = [
      'Authors,Title,Year,Source title,DOI,Abstract,Author Keywords,Index Keywords,Document Type,EID,Cited by',
      '"Delta, D.","Retracted Conference Notice",2021,"Proc. Ag","10.1000/retracted","","","","Retracted","2-s2.0-999","0"',
    ].join('\n');

    const batch1Res = importBatchToProject(container, projectId, {
      searchId: s1ScopusRes.value.id,
      fileName: 'scopus-s1.csv',
      fileContent: scopusCsv,
      removedAutomationContent: removedCsv,
      automationRemovedReason: 'Document type filter',
    });
    expect(batch1Res.ok).toBe(true);
    if (!batch1Res.ok) return;
    expect(batch1Res.value.duplicateSha256Warning).toBe(false);
    expect(batch1Res.value.batch.rowsInFile).toBe(3);
    expect(batch1Res.value.batch.rowsInserted).toBe(2);
    expect(batch1Res.value.batch.rowsInvalid).toBe(1);
    expect(batch1Res.value.batch.automationRemovedCount).toBe(1);

    const previewDup = previewImportFile(container, projectId, {
      fileName: 'scopus-s1-copy.csv',
      fileContent: scopusCsv,
    });
    expect(previewDup.ok && previewDup.value.duplicateBatches.length).toBe(1);

    const risContent = [
      'TY  - JOUR',
      'TI  - Edge Digital Twin for Autonomous Barn Ventilation Systems',
      'AU  - Alpha, A.',
      'PY  - 2024',
      'DO  - https://doi.org/10.1016/J.COMPAG.2024.01',
      'AB  - Enriched abstract from IEEE RIS export.',
      'KW  - edge controller',
      'ER  - ',
    ].join('\n');

    expect(
      previewImportFile(container, projectId, {
        fileName: 'ieee.ris',
        fileContent: risContent,
      }).ok
    ).toBe(true);

    const batch2Res = importBatchToProject(container, projectId, {
      searchId: s1IeeeRes.value.id,
      fileName: 'ieee.ris',
      fileContent: risContent,
    });
    expect(batch2Res.ok).toBe(true);
    if (!batch2Res.ok) return;
    expect(batch2Res.value.batch.rowsDupExisting).toBe(1);
    expect(batch2Res.value.batch.rowsInserted).toBe(0);

    const bibContent = `@article{key2023,
      title = {LoRaWAN Soil Moisture Twin with Edge Microcontroller Actuation},
      author = {Epsilon, E.},
      year = {2023},
      doi = {10.1109/IOT.2023.777},
      journal = {IEEE IoT J}
    }`;
    expect(
      previewImportFile(container, projectId, {
        fileName: 'backward.bib',
        fileContent: bibContent,
      }).ok
    ).toBe(true);

    expect(
      importBatchToProject(container, projectId, {
        searchId: backwardRes.value.id,
        fileName: 'backward.bib',
        fileContent: bibContent,
      }).ok
    ).toBe(true);

    expect(
      createManualRecord(container, projectId, {
        title: 'Hand-Entered Orchard Frost Protection Digital Twin',
        authors: 'Zeta, Z.',
        year: '2025',
        doi: '10.1016/j.compag.2025.999',
      }).ok
    ).toBe(true);

    const overview1 = getIdentificationOverview(container, projectId);
    expect(overview1.ok).toBe(true);
    if (!overview1.ok) return;
    expect(overview1.value.prismaReport.reconciliation.ok).toBe(true);
    expect(overview1.value.prismaReport.totalCanonicalRecords).toBe(4);
    expect(overview1.value.duplicateCandidates.length).toBeGreaterThanOrEqual(1);

    const candidate = overview1.value.duplicateCandidates[0]!;
    expect(
      resolveDuplicatePair(container, projectId, {
        recordAId: candidate.recordA.id,
        recordBId: candidate.recordB.id,
        action: 'MERGE_B_INTO_A',
        reason: 'Same study published as conference and journal extension',
      }).ok
    ).toBe(true);

    const overviewAfterMerge = getIdentificationOverview(container, projectId);
    expect(
      overviewAfterMerge.ok &&
        overviewAfterMerge.value.prismaReport.totalCanonicalRecords
    ).toBe(3);

    expect(
      resolveDuplicatePair(container, projectId, {
        recordAId: candidate.recordA.id,
        recordBId: candidate.recordB.id,
        action: 'SPLIT',
        reason: 'Distinct experimental deployments',
      }).ok
    ).toBe(true);

    const listRes = listProjectRecords(container, projectId, {
      query: 'Barn Ventilation',
      sourceDb: 'Scopus',
      searchArm: 'S1',
      status: 'CANONICAL',
    });
    expect(listRes.ok).toBe(true);
    if (!listRes.ok) return;
    expect(listRes.value.records.length).toBe(2);

    const targetRec =
      listRes.value.records.find(
        (r) => r.title === 'Edge Digital Twin for Autonomous Barn Ventilation Systems'
      ) ?? listRes.value.records[0]!;
    const tagRes = toggleRecordTag(
      container,
      projectId,
      targetRec.id,
      'benchmark'
    );
    expect(tagRes.ok && tagRes.value.tags).toEqual(['benchmark']);
    expect(
      toggleRecordTag(container, projectId, targetRec.id, 'benchmark').ok
    ).toBe(true);

    const detailRes = getRecordDetail(container, projectId, targetRec.id);
    expect(detailRes.ok && detailRes.value.sourceTrace.length).toBe(2);

    const csvExp = exportSearchLogCsv(container, projectId);
    expect(csvExp.ok && csvExp.value.content).toContain('Scopus');
  });
});
