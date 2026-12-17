import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  getIdentificationOverview,
  listProjectRecords,
  resolveDuplicatePair,
} from '../use-cases/dedupe-and-records-use-cases';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { getPrismaFlowDiagram, getPrismaFlowPdf } from '../use-cases/reporting-use-cases';
import { listEligibleCanonicalRecordsForStage } from '../use-cases/run-stage-helper';
import { createSearchEntry, importBatchToProject } from '../use-cases/search-and-import-use-cases';
import { assertOtherMethodsPrismaCloses } from '@/domain/reporting/prisma-helpers';
import { createContainer, type AppContainer } from '@/infra/container';

describe('PRISMA other-methods raw hits accounting and manual merge attribution', () => {
  let tempDir: string;
  let container: AppContainer;
  let projectId: string;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-prisma-om-merge-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
    const projRes = createProject(container, {
      name: 'Other Methods & Manual Merge Test',
      description: 'Verify pre-removal identified counts and manual merge column attribution',
    });
    if (!projRes.ok) throw new Error('Failed to create test project');
    projectId = projRes.value.id;

    const seeded = seedProtocolFromDocs(container, projectId);
    if (!seeded.ok) throw new Error('Failed to seed protocol');
    const frozen = freezeProtocol(container, projectId, seeded.value.id);
    if (!frozen.ok) throw new Error('Failed to freeze protocol');
  });

  afterEach(() => {
    container.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('counts manual merges in the merged record batch column, excludes merged records from unique/Stage 1, and closes other-methods arithmetic', async () => {
    const sScopus = createSearchEntry(container, projectId, {
      sourceDb: 'Scopus',
      searchArm: 'S1',
      searchDate: '2026-10-13',
      hitsReported: 3,
    });
    const sGs1 = createSearchEntry(container, projectId, {
      sourceDb: 'Google Scholar',
      searchArm: 'GS1',
      searchDate: '2026-11-07',
      hitsReported: 44900,
    });
    const sGs2 = createSearchEntry(container, projectId, {
      sourceDb: 'Google Scholar',
      searchArm: 'GS2',
      searchDate: '2026-11-07',
      hitsReported: 17300,
    });
    const sBack = createSearchEntry(container, projectId, {
      sourceDb: 'Citation chasing',
      searchArm: 'BACKWARD_CITATION',
      searchDate: '2026-11-27',
      hitsReported: 6,
    });
    const sFwd = createSearchEntry(container, projectId, {
      sourceDb: 'Citation chasing',
      searchArm: 'FORWARD_CITATION',
      searchDate: '2026-11-27',
      hitsReported: 3,
    });
    if (!sScopus.ok || !sGs1.ok || !sGs2.ok || !sBack.ok || !sFwd.ok) {
      throw new Error('Failed to create search entries');
    }

    const scopusCsv = [
      'Authors,Title,Year,Source title,DOI,Abstract,Author Keywords,Index Keywords,Document Type,EID,Cited by',
      '"Auth, A.","Cognitive Insights into Metaheuristic Digital Twin based Health Monitoring of DC-DC Converters",2022,"EPE","10.1109/EPE.2022.1","Abstract 1","","","Conference paper","2-s2.0-1","10"',
      '"Auth, B.","Edge Digital Twin for Precision Irrigation Scheduling",2024,"Sensors","10.3390/s24010001","Abstract 2","","","Article","2-s2.0-2","5"',
      '"Auth, C.","Edge Digital Twin for Precision Irrigation Schedule",2024,"Sensors","","Abstract 2b","","","Article","2-s2.0-3","1"',
    ].join('\n');
    const gs1Csv = [
      'Authors,Title,Year,Source title,DOI,Abstract,Author Keywords,Index Keywords,Document Type,EID,Cited by',
      '"Auth, B.","Edge Digital Twin for Precision Irrigation Scheduling",2024,"Sensors","10.3390/s24010001","Abstract 2","","","Article","gs1-1","5"',
      '"Auth, D.","Low-Latency Digital Twin Controller on Raspberry Pi",2025,"IoT J","10.1109/IOT.2025.10","Abstract 4","","","Article","gs1-2","2"',
    ].join('\n');
    const gs2Csv = [
      'Authors,Title,Year,Source title,DOI,Abstract,Author Keywords,Index Keywords,Document Type,EID,Cited by',
      '"Auth, E.","Greenhouse Edge Digital Twin Using Embedded Jetson Nano",2025,"AgriTech","10.1016/j.compag.2025.10","Abstract 5","","","Article","gs2-1","3"',
    ].join('\n');
    const backCsv = [
      'Authors,Title,Year,Source title,DOI,Abstract,Author Keywords,Index Keywords,Document Type,EID,Cited by',
      '"Auth, A.","Cognitive Insights on Metaheuristic Digital Twin Health Monitoring for DC-DC Converters",2022,"EPE","","Abstract 1","","","Conference paper","cc-b-1","10"',
      '"Auth, F.","Embedded FPGA Digital Twin for Smart Motor Fault Detection",2023,"TIE","10.1109/TIE.2023.11","Abstract 6","","","Article","cc-b-2","7"',
    ].join('\n');
    const fwdCsv = [
      'Authors,Title,Year,Source title,DOI,Abstract,Author Keywords,Index Keywords,Document Type,EID,Cited by',
      '"Auth, G.","Microcontroller Digital Twin Telemetry with Bounded Runtime",2026,"JESTPE","10.1109/JESTPE.2026.22","Abstract 7","","","Article","cc-f-1","1"',
    ].join('\n');

    const b1 = importBatchToProject(container, projectId, { searchId: sScopus.value.id, fileName: 'scopus.csv', fileContent: scopusCsv });
    const b2 = importBatchToProject(container, projectId, {
      searchId: sGs1.value.id, fileName: 'gs1.csv', fileContent: gs1Csv,
      automationRemovedCount: 15, automationRemovedReason: 'Ineligible document types removed before import',
    });
    const b3 = importBatchToProject(container, projectId, {
      searchId: sGs2.value.id, fileName: 'gs2.csv', fileContent: gs2Csv,
      automationRemovedCount: 31, automationRemovedReason: 'Ineligible document types removed before import',
    });
    const b4 = importBatchToProject(container, projectId, {
      searchId: sBack.value.id, fileName: 'back.csv', fileContent: backCsv,
      automationRemovedCount: 4, automationRemovedReason: 'Document type not Article/Conference paper and non-English (1 Chinese)',
    });
    const b5 = importBatchToProject(container, projectId, {
      searchId: sFwd.value.id, fileName: 'fwd.csv', fileContent: fwdCsv,
      automationRemovedCount: 2, automationRemovedReason: 'Document type not Article/Conference paper and non-English (1 Chinese)',
    });
    expect([b1.ok, b2.ok, b3.ok, b4.ok, b5.ok].every(Boolean)).toBe(true);

    const allBeforeMerge = listProjectRecords(container, projectId, { status: 'CANONICAL' });
    expect(allBeforeMerge.ok).toBe(true);
    if (!allBeforeMerge.ok) return;
    const findId = (needle: string) => allBeforeMerge.value.records.find((r) => r.title.includes(needle))!.id;

    const scopusTargetId = findId('Health Monitoring of DC-DC Converters');
    const backwardMergedId = findId('Health Monitoring for DC-DC Converters');
    const scopusIrrigA = findId('Irrigation Scheduling');
    const scopusIrrigB = findId('Irrigation Schedule');

    // Manual merge 1: OTHER_METHODS (BACKWARD_CITATION) merged into DATABASES (Scopus)
    const mergeOm = resolveDuplicatePair(container, projectId, {
      recordAId: scopusTargetId,
      recordBId: backwardMergedId,
      action: 'MERGE_B_INTO_A',
      reason: 'duplicate',
    });
    expect(mergeOm.ok).toBe(true);

    // Manual merge 2: DATABASES (Scopus) merged into DATABASES (Scopus)
    const mergeDb = resolveDuplicatePair(container, projectId, {
      recordAId: scopusIrrigA,
      recordBId: scopusIrrigB,
      action: 'MERGE_B_INTO_A',
      reason: 'duplicate',
    });
    expect(mergeDb.ok).toBe(true);

    // Merged record no longer counts as canonical or enters Stage 1
    const canonicalAfter = listProjectRecords(container, projectId, { status: 'CANONICAL' });
    expect(canonicalAfter.ok).toBe(true);
    if (canonicalAfter.ok) {
      const ids = new Set(canonicalAfter.value.records.map((r) => r.id));
      expect(ids.has(backwardMergedId)).toBe(false);
      expect(ids.has(scopusIrrigB)).toBe(false);
      expect(canonicalAfter.value.totalCanonical).toBe(6);
      expect(canonicalAfter.value.totalMerged).toBe(2);
    }
    const stage1Pool = listEligibleCanonicalRecordsForStage(container, projectId, 'STAGE_1');
    const stage1Ids = new Set(stage1Pool.map((r) => r.id));
    expect(stage1Ids.has(backwardMergedId)).toBe(false);
    expect(stage1Ids.has(scopusIrrigB)).toBe(false);
    expect(stage1Pool).toHaveLength(6);

    // Identification overview splits manual merges by batch column
    const overview = getIdentificationOverview(container, projectId);
    expect(overview.ok).toBe(true);
    if (!overview.ok) return;
    expect(overview.value.prismaReport.databaseDuplicatesRemoved).toBe(1);
    expect(overview.value.prismaReport.otherMethodsDuplicatesRemoved).toBe(2); // 1 DOI dup in GS1 + 1 manual merge from BACKWARD_CITATION
    expect(overview.value.prismaReport.otherMethodsRecordsIdentified).toBe(58); // GS (2+15 + 1+31 = 49) + CC (2+4 + 1+2 = 9)
    expect(overview.value.prismaReport.reconciliation.ok).toBe(true);

    // PRISMA flow & SVG/PDF close cleanly
    const flowRes = getPrismaFlowDiagram(container, projectId);
    expect(flowRes.ok).toBe(true);
    if (!flowRes.ok) return;
    const { metrics, svg } = flowRes.value;
    expect(metrics.databaseDuplicatesRemoved).toBe(1);
    expect(metrics.otherMethodsRecordsIdentified).toBe(58);
    expect(metrics.otherMethodsAutomationRemoved).toBe(52);
    expect(metrics.otherMethodsDuplicatesRemoved).toBe(2);
    expect(metrics.otherMethodsUniqueRecords).toBe(4); // 58 - 52 - 2 = 4 (GS 2 + CC 2)
    expect(metrics.reconciliation.otherIdentificationDiff).toBe(0);
    expect(metrics.reconciliation.status).toBe('Incomplete (6 awaiting)');
    expect(() => assertOtherMethodsPrismaCloses(metrics)).not.toThrow();

    expect(svg).toContain('Google Scholar: n = 49 (GS1 17, GS2 32; of 62,200 hits)');
    expect(svg).toContain('Citation chasing: n = 9 (backward 6, forward 3)');
    expect(svg).toContain('Total identified: n = 58');
    expect(svg).toContain('Removed before screening — ineligible document type or language: n = 52');
    expect(svg).toContain('Duplicates removed: n = 2');
    expect(svg).toContain('Unique records: n = 4');

    const pdfRes = await getPrismaFlowPdf(container, projectId);
    expect(pdfRes.ok).toBe(true);
    if (pdfRes.ok) {
      expect(pdfRes.value.pdfBytes.byteLength).toBeGreaterThan(1000);
    }
  });
});
