import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { WorkbenchModeProvider } from '@/ui/lib/workbench-mode';
import { ValidationSummaryPanel } from '@/ui/screens/reports/ValidationSummaryPanel';
import { ExplorerExportStatusBanner } from '@/ui/screens/reports/ExplorerExportStatusBanner';
import {
  bindLocalPdfToRecord,
  clearAllLocalPdfs,
  ingestLocalPdfFiles,
  initLocalPdfCatalog,
  resetLocalPdfStore,
} from '@/ui/lib/local-pdf-store';
import type { JourneyRecordRowDto, RecordJourneyDetailDto } from '@/domain/journey/types';

function makeJourneyRow(id: string): JourneyRecordRowDto {
  return {
    recordId: id, shortId: id.slice(-6), title: `Study ${id}`, authors: 'A. Alpha',
    year: 2026, doi: null, arm: 'DATABASES', sourceDb: 'Scopus', canonicalIntoId: null,
    primaryStudyRecordId: null, isBenchmark: false, terminalBucket: 'total_included',
    terminalLabel: 'Included', primaryReason: null, decisionActor: 'HUMAN_CONFIRMED',
    qaBand: 'HIGH', codingStatus: 'CODED', rCount: 2, buckets: ['total_included'], steps: [],
  };
}

function makeJourneyDetail(id: string): RecordJourneyDetailDto {
  return {
    recordId: id, shortId: id.slice(-6), title: `Study ${id}`, authors: 'A. Alpha',
    year: 2026, venue: 'IEEE', doi: null, arm: 'DATABASES', canonicalIntoId: null,
    primaryStudyRecordId: null, isBenchmark: false, steps: [], stage0Sources: [],
    snowballLinks: [], dedupe: { canonicalTargetId: null, mergedChildren: [], companionRecords: [], decisions: [] },
    stage1: null,
    retrieval: {
      effectiveStatus: 'RETRIEVED', notRetrievedReason: null,
      files: [{ id: 'f1', fileName: `${id}.pdf`, fileSha256: '', sizeBytes: 12, pageCount: 2, matchedBy: 'MANUAL', latestCheckStatus: null, latestDecision: null, latestDecisionNote: null }],
      derivatives: [], events: [],
    },
    stage2: null, stage3: null,
    stage4: {
      status: 'CODED', primaryStudyRecordId: null, coderType: 'HUMAN', codebookVersion: '2.3.0',
      codebookSha256: null, rCount: 2, mCount: 0, nCount: 0, rmnDimensions: null, validationFlags: [], supersessionCount: 0,
    },
    auditEvents: [],
  };
}

describe('M5.57 Explorer Export Status, Read-Only Validation Link & Session PDF Store', () => {
  beforeEach(() => {
    resetLocalPdfStore();
  });

  it('hides Open Validation link in read-only mode while showing it in live mode', () => {
    const readOnlyHtml = renderToStaticMarkup(
      React.createElement(WorkbenchModeProvider, {
        mode: 'readonly',
        archiveMeta: null,
        children: React.createElement(ValidationSummaryPanel, { summary: null, busy: false }),
      })
    );
    expect(readOnlyHtml).not.toContain('Open Validation');
    expect(readOnlyHtml).toContain('Validation &amp; Checks Summary');

    const liveHtml = renderToStaticMarkup(
      React.createElement(WorkbenchModeProvider, {
        mode: 'live',
        archiveMeta: null,
        children: React.createElement(ValidationSummaryPanel, { summary: null, busy: false }),
      })
    );
    expect(liveHtml).toContain('Open Validation');
  });

  it('renders ExplorerExportStatusBanner across building, downloading, error, and completed states', () => {
    const buildingHtml = renderToStaticMarkup(
      React.createElement(ExplorerExportStatusBanner, {
        state: { phase: 'BUILDING', variant: 'full', includeHumanNotes: true, startedAtMs: Date.now(), bytesReceived: 0, totalBytes: null },
        onCancel: vi.fn(),
      })
    );
    expect(buildingHtml).toContain('Building Read-Only SLR Workbench HTML (Full)...');
    expect(buildingHtml).toContain('Cancel');
    expect(buildingHtml).toContain('Human notes included');

    const downloadingHtml = renderToStaticMarkup(
      React.createElement(ExplorerExportStatusBanner, {
        state: { phase: 'DOWNLOADING', variant: 'light', includeHumanNotes: false, startedAtMs: Date.now(), bytesReceived: 512 * 1024, totalBytes: 1024 * 1024 },
        onCancel: vi.fn(),
      })
    );
    expect(downloadingHtml).toContain('Downloading HTML archive (Light)...');
    expect(downloadingHtml).toContain('50%');
    expect(downloadingHtml).toContain('Human notes stripped');

    const errHtml = renderToStaticMarkup(
      React.createElement(ExplorerExportStatusBanner, { error: 'Export failed', onDismissError: vi.fn() })
    );
    expect(errHtml).toContain('Export failed');
    expect(errHtml).toContain('Dismiss');

    const doneHtml = renderToStaticMarkup(
      React.createElement(ExplorerExportStatusBanner, {
        completed: { fileName: 'proj-slr-workbench-full.html', sizeBytes: 2 * 1024 * 1024, durationMs: 1850, variant: 'full' },
      })
    );
    expect(doneHtml).toContain('Last export:');
    expect(doneHtml).toContain('proj-slr-workbench-full.html');
    expect(doneHtml).toContain('1.9 s');
  });

  it('ingests valid PDFs into session RAM, rejects non-PDFs, binds manually, and clears cleanly', async () => {
    initLocalPdfCatalog([makeJourneyRow('rec-1')], { 'rec-1': makeJourneyDetail('rec-1') });

    const invalidFile = new File([new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00])], 'not-a-pdf.zip', { type: 'application/zip' });
    const validBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a]);
    const validFile = new File([validBytes], 'rec-1.pdf', { type: 'application/pdf' });

    const res = await ingestLocalPdfFiles([invalidFile, validFile]);
    expect(res.loadedCount).toBe(1);
    expect(res.rejectedFiles).toEqual(['not-a-pdf.zip']);

    bindLocalPdfToRecord('local-pdf-1', null);
    bindLocalPdfToRecord('local-pdf-1', 'rec-1');
    clearAllLocalPdfs();
  });
});
