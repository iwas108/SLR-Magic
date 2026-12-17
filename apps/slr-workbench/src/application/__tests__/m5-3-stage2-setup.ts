import fs from 'node:fs';
import path from 'node:path';
import type { ClockPort } from '../ports';
import type { IdentificationRepositoryPort } from '../ports/identification-ports';
import type { ScreeningRepositoryPort } from '../ports/screening-ports';
import type { FulltextRepositoryPort } from '../ports/fulltext-ports';
import type { ProtocolUseCaseDeps } from '../use-cases/protocol-use-cases';
import type { CanonicalRecord } from '@/domain/identification/types';
import { getResolvedPdfRoot } from '@/application/use-cases/pdf-storage-config';
import { freezeProtocol, seedProtocolFromDocs } from '@/application/use-cases/protocol-use-cases';

export interface Stage2SetupDeps extends ProtocolUseCaseDeps {
  readonly clock: ClockPort;
  readonly identification: IdentificationRepositoryPort;
  readonly fulltexts: FulltextRepositoryPort;
  readonly screening: ScreeningRepositoryPort;
}

export function setupFrozenProtocol(container: Stage2SetupDeps, projectId: string): string {
  const seedRes = seedProtocolFromDocs(container, projectId);
  if (!seedRes.ok) throw new Error('Failed to seed protocol');
  const frzRes = freezeProtocol(container, projectId, seedRes.value.id);
  if (!frzRes.ok) throw new Error('Failed to freeze protocol');
  return frzRes.value.id;
}

export function setupRecordsWithFiles(container: Stage2SetupDeps, projectId: string, count: number): CanonicalRecord[] {
  const nowIso = container.clock.nowIso();
  const records: CanonicalRecord[] = [];
  for (let i = 1; i <= count; i++) {
    const id = `rec-s2-${String(i).padStart(3, '0')}`;
    records.push({
      id, projectId, title: `Study ${i} on Edge Digital Twins`,
      titleNorm: `study ${i} on edge digital twins`,
      authors: 'Author et al.', year: 2024, doi: `10.1000/s2.${i}`,
      doiNorm: `10.1000/s2.${i}`, venue: 'IEEE Trans', documentType: 'article',
      abstract: `Abstract for study ${i}`, authorKeywords: '', indexTerms: '',
      canonicalIntoId: null, dbRecordId: null, citationCount: null,
      createdAt: nowIso, updatedAt: nowIso,
    });
  }
  container.identification.insertSearch(projectId, {
    id: `search-${projectId}`, projectId, searchArm: 'S1', sourceDb: 'Other',
    prismaColumn: 'DATABASES', platformInterface: 'Web', searchDate: '2026-10-28',
    searchString: 'edge digital twins', filters: 'None', hitsReported: count,
    notes: '', createdAt: nowIso,
  });
  container.identification.saveBatchAtomic(projectId, {
    batch: {
      id: `batch-${projectId}`, projectId, searchId: `search-${projectId}`,
      format: 'GENERIC_CSV', fileName: 'test.csv', fileSha256: 'sha-src',
      rowsInFile: count, rowsInvalid: 0, rowsDupWithinFile: 0, rowsDupExisting: 0,
      rowsInserted: count, automationRemovedCount: 0, automationRemovedReason: '',
      otherRemovedCount: 0, otherRemovedReason: '', isLegacy: false, notes: '',
      createdAt: nowIso,
    },
    sourceRows: [], newRecords: records, updatedRecords: [], recordSources: [],
  });

  for (let i = 1; i <= count; i++) {
    const rec = records[i - 1]!;
    const fileId = `file-${rec.id}`;
    const relPath = `pdfs/${projectId}/${rec.id}.pdf`;
    if (process.env.SLR_PDF_ROOT) {
      const diskPath = path.resolve(getResolvedPdfRoot(), relPath);
      fs.mkdirSync(path.dirname(diskPath), { recursive: true });
      fs.writeFileSync(diskPath, '%PDF-1.4 mock');
    }
    container.fulltexts.insertFileWithTextsAndEvent(
      projectId,
      {
        id: fileId,
        projectId,
        recordId: rec.id,
        relativePath: relPath,
        fileName: `${rec.id}.pdf`,
        fileSha256: `sha-${rec.id}`,
        sizeBytes: 50000,
        pageCount: 10,
        matchedBy: 'MANUAL',
        createdAt: nowIso,
      },
      [
        {
          id: `p-${rec.id}-1`,
          projectId,
          fileId,
          pageNumber: 1,
          textRaw: 'Introduction page 1 of text for screening',
          textNorm: 'introduction page 1 of text for screening',
          createdAt: nowIso,
        },
      ],
      {
        id: `ev-${fileId}`,
        projectId,
        recordId: rec.id,
        status: 'RETRIEVED',
        source: 'MANUAL',
        notRetrievedReason: null,
        fileId,
        detailJson: '{}',
        createdAt: nowIso,
      }
    );
    container.fulltexts.insertFileCheckDecision(projectId, {
      id: `dec-${fileId}`,
      projectId,
      fileId,
      action: 'CONFIRM',
      note: 'Confirmed eligible',
      actor: 'HUMAN',
      createdAt: nowIso,
    });
    container.screening.insertHumanDecision(projectId, {
      id: `dec-s1-${rec.id}`,
      projectId,
      recordId: rec.id,
      stage: 'STAGE_1',
      mode: 'STANDARD',
      sampleId: null,
      decision: 'INCLUDE',
      primaryCode: 'NONE',
      allCodes: [],
      qaScoresJson: null,
      qaTotal: null,
      qaBand: null,
      rationale: 'Included in Stage 1',
      protocolVersionId: null,
      createdAt: nowIso,
    });
  }
  return records;
}

export function setupStage2ReferenceDecisions(
  container: Stage2SetupDeps,
  projectId: string,
  records: CanonicalRecord[],
  includeCount: number
) {
  const nowIso = container.clock.nowIso();
  const refDecs = records.map((r, idx) => ({
    id: `ref-${r.id}`,
    projectId,
    recordId: r.id,
    stage: 'STAGE_2' as const,
    decision: (idx < includeCount ? 'INCLUDE' : 'EXCLUDE') as 'INCLUDE' | 'EXCLUDE',
    exclusionCode: idx < includeCount ? null : `EC-${(idx % 6) + 4}`,
    disagreementLabel: null,
    sourceLabel: 'v1',
    notes: '',
    createdAt: nowIso,
  }));
  container.identification.insertReferenceDecisions(projectId, refDecs);
  return refDecs;
}

