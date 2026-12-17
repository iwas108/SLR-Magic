import { describe, expect, it } from 'vitest';
import {
  generateSearchAndImportLogCsv,
  generateDeduplicationLogCsv,
  generateRmnSynthesisCsv,
} from '../reporting/synthesis-exports';
import type { SearchEntry, ImportBatch } from '@/domain/identification/types';

describe('domain/reporting/synthesis-exports', () => {
  it('generates search and import log CSV with escaping and defaults', () => {
    const search1: SearchEntry = {
      id: 's-1',
      projectId: 'proj-1',
      sourceDb: 'Scopus',
      searchArm: 'S1',
      prismaColumn: 'DATABASES',
      platformInterface: 'Elsevier Scopus Web',
      searchDate: '2026-10-18',
      searchString: 'TITLE-ABS-KEY("digital twin" AND agriculture)',
      filters: 'LIMIT-TO(DOCTYPE, "ar")',
      hitsReported: 150,
      notes: '',
      createdAt: '2026-10-18T10:00:00Z',
    };

    const batch1: ImportBatch = {
      id: 'b-1',
      projectId: 'proj-1',
      searchId: 's-1',
      format: 'RIS',
      fileName: 'scopus_results.ris',
      fileSha256: 'abc123sha',
      rowsInFile: 150,
      rowsInvalid: 0,
      rowsDupWithinFile: 2,
      rowsDupExisting: 5,
      rowsInserted: 143,
      automationRemovedCount: 0,
      automationRemovedReason: '',
      otherRemovedCount: 0,
      otherRemovedReason: '',
      isLegacy: false,
      notes: '',
      createdAt: '2026-10-18T10:05:00Z',
    };

    const search2: SearchEntry = {
      id: 's-2',
      projectId: 'proj-1',
      sourceDb: 'Web of Science',
      searchArm: 'OTHER',
      prismaColumn: 'OTHER_METHODS',
      platformInterface: 'Clarivate Web of Science',
      searchDate: '2026-10-18',
      searchString: 'TS=(farming,\n"precision")',
      filters: undefined as unknown as string,
      hitsReported: null,
      notes: '',
      createdAt: '2026-10-18T11:00:00Z',
    };

    const batch2: ImportBatch = {
      id: 'b-2',
      projectId: 'proj-1',
      searchId: 's-2',
      format: 'BIBTEX',
      fileName: 'wos,"export".bib',
      fileSha256: 'def456sha',
      rowsInFile: 50,
      rowsInvalid: 1,
      rowsDupWithinFile: 0,
      rowsDupExisting: 0,
      rowsInserted: 49,
      automationRemovedCount: 2,
      automationRemovedReason: 'Year filter',
      otherRemovedCount: 1,
      otherRemovedReason: 'Corrupted record',
      isLegacy: false,
      notes: '',
      createdAt: '2026-10-18T11:05:00Z',
    };

    const csv = generateSearchAndImportLogCsv([
      { search: search1, batch: batch1 },
      { search: search2, batch: batch2 },
    ]);

    expect(csv).toContain('Search_ID,Source_Database,Search_Arm,PRISMA_Column');
    expect(csv).toContain('Search_String');
    expect(csv).toContain('Filters');
    expect(csv).toContain('Hits_Reported');
    expect(csv).toContain('"TITLE-ABS-KEY(""digital twin"" AND agriculture)"');
    expect(csv).toContain('"LIMIT-TO(DOCTYPE, ""ar"")"');
    expect(csv).toContain('"wos,""export"".bib"');
    expect(csv).toContain('150');
  });

  it('generates deduplication log CSV with null fields and special characters', () => {
    const csv = generateDeduplicationLogCsv([
      {
        recordId: 'rec-1',
        title: 'Digital Twin for "Smart Farming"',
        year: 2024,
        doi: '10.1016/j.agr.2024.01',
        matchedBy: 'DOI_EXACT',
        status: 'MERGED',
        canonicalIntoId: 'rec-0',
        createdAt: '2026-10-18T10:10:00Z',
      },
      {
        recordId: 'rec-2',
        title: 'Simple title',
        year: null,
        doi: null,
        matchedBy: null,
        status: 'CANONICAL',
        canonicalIntoId: null,
        createdAt: '2026-10-18T10:10:00Z',
      },
    ]);

    expect(csv).toContain('Record_ID,Identification_Arm,Title,Year,DOI,Matched_By,Status,Canonical_Record_ID,Created_At');
    expect(csv).toContain('"Digital Twin for ""Smart Farming"""');
    expect(csv).toContain('rec-1');
    expect(csv).toContain('rec-0');
    expect(csv).toContain('NONE');
  });

  it('generates RMN synthesis CSV with all optional fields and flags', () => {
    const csv = generateRmnSynthesisCsv([
      {
        studyId: 'std-1',
        recordId: 'rec-1',
        title: 'Greenhouse DT: A Comprehensive Review, Part 1',
        authors: 'Smith, J.; Doe, A.',
        year: 2023,
        doi: '10.1000/182',
        venue: 'Computers and Electronics in Agriculture',
        statusLatency: 'REPORTED',
        statusMemory: 'NOT_REPORTED',
        statusEnergy: 'MEASURED',
        statusThermal: 'ESTIMATED',
        statusNetwork: 'SIMULATED',
        statusComputeUtil: 'REPORTED',
        statusSizeMass: 'NOT_REPORTED',
        lowestTwinTier: 'TIER_1',
        agriLabel: 'CROPS',
        fullFootprint: true,
        hilFlag: false,
      },
      {
        studyId: 'std-2',
        recordId: 'rec-2',
        title: 'Minimal study without optionals',
        authors: null,
        year: null,
        doi: null,
        venue: null,
        statusLatency: 'NOT_REPORTED',
        statusMemory: 'NOT_REPORTED',
        statusEnergy: 'NOT_REPORTED',
        statusThermal: 'NOT_REPORTED',
        statusNetwork: 'NOT_REPORTED',
        statusComputeUtil: 'NOT_REPORTED',
        statusSizeMass: 'NOT_REPORTED',
        lowestTwinTier: null,
        agriLabel: null,
        fullFootprint: null,
        hilFlag: null,
      },
    ]);

    expect(csv).toContain('Study_ID,Record_ID,Title,Year,DOI,Authors,Venue,Status_Latency');
    expect(csv).toContain('"Greenhouse DT: A Comprehensive Review, Part 1"');
    expect(csv).toContain('"Smith, J.; Doe, A."');
    expect(csv).toContain('std-1');
    expect(csv).toContain('std-2');
    expect(csv).toContain('true');
  });
});
