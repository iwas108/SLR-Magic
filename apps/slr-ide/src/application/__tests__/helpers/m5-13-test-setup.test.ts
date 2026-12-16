import fs from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import type { AppContainer } from '@/infra/container';
import type { CanonicalRecord, ImportBatch, RecordSource, SearchEntry, SourceRow } from '@/domain/identification/types';
import { seedProtocolFromDocs } from '../../use-cases/protocol-use-cases';
import { getResolvedPdfRoot } from '../../use-cases/pdf-storage-config';

it('provides fixture setup helper for M5.13 workflow tests', () => {
  expect(typeof setupM513WorkflowFixture).toBe('function');
});

export async function setupM513WorkflowFixture(params: {
  container: AppContainer;
  projectId: string;
  recMissingId: string;
  recReadyId: string;
  recOaId: string;
  recLandingId: string;
  recClosedId: string;
}): Promise<void> {
  const { container, projectId, recMissingId, recReadyId, recOaId, recLandingId, recClosedId } = params;

  container.projects.insert({
    id: projectId,
    name: 'M5.13 Test Project',
    description: 'Testing full retrieval workflow and PRISMA integration',
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
  });

  const seed = seedProtocolFromDocs(container, projectId);
  if (!seed.ok) throw new Error('Protocol seed failed');
  const pvId = seed.value.id;

  const testRecords: CanonicalRecord[] = [
    {
      id: recMissingId, projectId, title: 'Crop Disease Detection with "Quotes" and, Comma',
      titleNorm: 'crop disease detection with quotes and comma', authors: 'Smith, John; Doe, Jane',
      year: 2024, doi: '10.1016/j.compag.2024.101', doiNorm: '10.1016/j.compag.2024.101',
      venue: 'Computers and Electronics in Agriculture', documentType: 'article', abstract: 'Test abstract',
      authorKeywords: '', indexTerms: '', canonicalIntoId: null, dbRecordId: null, citationCount: null,
      createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z',
    },
    {
      id: recReadyId, projectId, title: 'Edge Digital Twin Architecture for Microcontrollers',
      titleNorm: 'edge digital twin architecture for microcontrollers', authors: 'Taylor, Kevin; Evans, Sarah',
      year: 2023, doi: '10.1109/access.2023.202', doiNorm: '10.1109/access.2023.202',
      venue: 'IEEE Access', documentType: 'article', abstract: 'Test abstract ready',
      authorKeywords: '', indexTerms: '', canonicalIntoId: null, dbRecordId: null, citationCount: null,
      createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z',
    },
    {
      id: recOaId, projectId, title: 'Open Access Harvest Scheduling with Sensors',
      titleNorm: 'open access harvest scheduling with sensors', authors: 'Wang, Li',
      year: 2025, doi: '10.1007/s11119-025-003', doiNorm: '10.1007/s11119-025-003',
      venue: 'Precision Agriculture', documentType: 'article', abstract: 'OA test abstract',
      authorKeywords: '', indexTerms: '', canonicalIntoId: null, dbRecordId: null, citationCount: null,
      createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z',
    },
    {
      id: recLandingId, projectId, title: 'Aquaculture Aeration Control System',
      titleNorm: 'aquaculture aeration control system', authors: 'Fisher, Bob',
      year: 2022, doi: '10.1016/j.aqua.landing.004', doiNorm: '10.1016/j.aqua.landing.004',
      venue: 'Aquacultural Engineering', documentType: 'article', abstract: 'Landing only test abstract',
      authorKeywords: '', indexTerms: '', canonicalIntoId: null, dbRecordId: null, citationCount: null,
      createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z',
    },
    {
      id: recClosedId, projectId, title: 'Closed Paywalled Farm Telemetry Review',
      titleNorm: 'closed paywalled farm telemetry review', authors: 'Adams, David',
      year: 2021, doi: '10.1049/iet.closed.005', doiNorm: '10.1049/iet.closed.005',
      venue: 'IET Cyber-Physical Systems', documentType: 'review', abstract: 'Closed review abstract',
      authorKeywords: '', indexTerms: '', canonicalIntoId: null, dbRecordId: null, citationCount: null,
      createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z',
    },
  ];

  const isoDate = '2026-11-01T00:00:00.000Z';
  const search: SearchEntry = {
    id: `search-${projectId}`,
    projectId,
    sourceDb: 'Scopus',
    searchArm: 'S1',
    prismaColumn: 'DATABASES',
    platformInterface: '',
    searchDate: '2026-11-01',
    searchString: 'test query',
    filters: '',
    hitsReported: 5,
    notes: 'initial search',
    createdAt: isoDate,
  };
  container.identification.insertSearch(projectId, search);

  const batch: ImportBatch = {
    id: `batch-${projectId}`,
    projectId,
    searchId: search.id,
    format: 'SCOPUS_CSV',
    fileName: 'test-file.csv',
    fileSha256: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    rowsInFile: testRecords.length,
    rowsInvalid: 0,
    rowsDupWithinFile: 0,
    rowsDupExisting: 0,
    rowsInserted: testRecords.length,
    automationRemovedCount: 0,
    automationRemovedReason: '',
    otherRemovedCount: 0,
    otherRemovedReason: '',
    isLegacy: false,
    notes: '',
    createdAt: isoDate,
  };

  const sourceRows: SourceRow[] = testRecords.map((r, i) => ({
    id: `row-${r.id}`,
    projectId,
    batchId: batch.id,
    rowIndex: i + 1,
    dbRecordId: null,
    rawDoi: r.doi,
    rawTitle: r.title,
    rawYear: String(r.year),
    rawAuthors: r.authors,
    rawRowJson: '{}',
    createdAt: isoDate,
  }));

  const recordSources: RecordSource[] = testRecords.map((r) => ({
    id: `rs-${r.id}`,
    projectId,
    batchId: batch.id,
    sourceRowId: `row-${r.id}`,
    recordId: r.id,
    status: 'PRIMARY',
    matchedBy: null,
    createdAt: isoDate,
  }));

  container.identification.saveBatchAtomic(projectId, {
    batch,
    sourceRows,
    newRecords: testRecords,
    updatedRecords: [],
    recordSources,
  });

  for (const r of testRecords) {
    container.screening.insertHumanDecision(projectId, {
      id: `hd-${r.id}`,
      projectId,
      recordId: r.id,
      stage: 'STAGE_1',
      mode: 'STANDARD',
      sampleId: null,
      decision: 'INCLUDE',
      primaryCode: null,
      allCodes: [],
      qaScoresJson: null,
      qaTotal: null,
      qaBand: null,
      rationale: 'Included in Stage 1',
      protocolVersionId: pvId,
      createdAt: '2026-11-01T00:00:00.000Z',
    });
  }

  // Attach missing-on-disk file to recMissingId
  container.fulltexts.insertFileWithTextsAndEvent(
    projectId,
    {
      id: 'file-missing',
      projectId,
      recordId: recMissingId,
      fileName: `${recMissingId}.pdf`,
      relativePath: path.posix.join('pdfs', projectId, 'missing_nonexistent.pdf'),
      fileSha256: 'sha-missing',
      sizeBytes: 1024,
      pageCount: 5,
      matchedBy: 'RECORD_ID_FILENAME',
      createdAt: '2026-11-01T01:00:00.000Z',
    },
    [],
    {
      id: 'ev-missing',
      projectId,
      recordId: recMissingId,
      status: 'RETRIEVED',
      source: 'FOLDER_MATCH',
      notRetrievedReason: null,
      fileId: 'file-missing',
      detailJson: '{}',
      createdAt: '2026-11-01T01:00:00.000Z',
    }
  );

  // Attach ready file with disk existence and v2 text
  const readyPdfPath = path.resolve(getResolvedPdfRoot(), 'pdfs', projectId, `${recReadyId}.pdf`);
  fs.mkdirSync(path.dirname(readyPdfPath), { recursive: true });
  fs.writeFileSync(readyPdfPath, '%PDF-1.4 mock ready content');

  container.fulltexts.insertFileWithTextsAndEvent(
    projectId,
    {
      id: 'file-ready',
      projectId,
      recordId: recReadyId,
      fileName: `${recReadyId}.pdf`,
      relativePath: path.posix.join('pdfs', projectId, `${recReadyId}.pdf`),
      fileSha256: 'sha-ready',
      sizeBytes: 2048,
      pageCount: 10,
      matchedBy: 'RECORD_ID_FILENAME',
      createdAt: '2026-11-01T02:00:00.000Z',
    },
    [
      {
        id: 'text-ready-1',
        projectId,
        fileId: 'file-ready',
        pageNumber: 1,
        textRaw: 'Ready study on digital twin architecture',
        textNorm: 'ready study on digital twin architecture',
        extractorVersion: 2,
        createdAt: '2026-11-01T02:00:00.000Z',
      },
    ],
    {
      id: 'ev-ready',
      projectId,
      recordId: recReadyId,
      status: 'RETRIEVED',
      source: 'FOLDER_MATCH',
      notRetrievedReason: null,
      fileId: 'file-ready',
      detailJson: '{}',
      createdAt: '2026-11-01T02:00:00.000Z',
    },
    {
      id: 'chk-ready',
      projectId,
      fileId: 'file-ready',
      status: 'OK',
      reasonsJson: '[]',
      titleSimilarity: 0.95,
      matchedRule: 'TITLE_EXACT',
      settingsJson: '{}',
      settingsHash: 'hash',
      checkedAt: '2026-11-01T02:00:00.000Z',
    }
  );
}
