import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { SimulatedUnpaywallClient } from '@/test-support/retrieval/simulated-unpaywall-client';
import { CachingUnpaywallClient } from '@/infra/unpaywall/unpaywall-client';
import { batchLookupUnpaywall, lookupUnpaywallForRecord } from '../use-cases/fulltext-unpaywall';
import { updateUnpaywallConfig } from '../use-cases/fulltext-use-cases';
import {
  exportRetrievalErrorsCsv,
  exportRetrievalQueueCsv,
} from '../use-cases/fulltext-export-use-cases';
import { getResolvedPdfRoot } from '../use-cases/pdf-storage-config';
import { setupM513WorkflowFixture } from './helpers/m5-13-test-setup.test';

describe('M5.13.1 Bulk Unpaywall Fixes', () => {
  let tempDir: string;
  let container: AppContainer;
  let simClient: SimulatedUnpaywallClient;
  const projectId = 'proj-m513-1-fixes';
  const recMissingId = '01M51FIX000000000000000000';
  const recReadyId = '01M51FIX000000000000000001';
  const recOaId = '01M51FIX000000000000000002';
  const recLandingId = '01M51FIX000000000000000003';
  const recClosedId = '01M51FIX000000000000000004';
  function setRecordDoi(recordId: string, doi: string): void {
    container.sqlite.prepare('UPDATE records SET doi = ?, doi_norm = ? WHERE id = ?').run(doi, doi.toLowerCase().trim(), recordId);
  }

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m513-1-test-'));
    const libraryDir = path.join(tempDir, 'pdf_library');
    fs.mkdirSync(libraryDir, { recursive: true });

    simClient = new SimulatedUnpaywallClient();
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
      pdfLibraryDir: libraryDir,
      unpaywallClient: simClient,
    });

    await setupM513WorkflowFixture({
      container,
      projectId,
      recMissingId,
      recReadyId,
      recOaId,
      recLandingId,
      recClosedId,
    });
  });

  afterAll(() => {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
      fs.rmSync(path.resolve(getResolvedPdfRoot(), 'pdfs', projectId), { recursive: true, force: true });
    } catch { /* ignore */ }
  });

  it('Section 1: configuration errors return immediately without host breaker errors', async () => {
    // 1. Unpaywall disabled
    updateUnpaywallConfig(container, { enabled: false, contactEmail: 'test@example.org' });
    const disabledRes = await batchLookupUnpaywall(container, projectId, { delayMs: 0 });
    expect(disabledRes.ok).toBe(false);
    if (!disabledRes.ok) {
      expect(disabledRes.error).toContain('disabled');
    }

    // 2. Unpaywall enabled but missing email
    updateUnpaywallConfig(container, { enabled: true, contactEmail: '' });
    const noEmailRes = await batchLookupUnpaywall(container, projectId, { delayMs: 0 });
    expect(noEmailRes.ok).toBe(false);
    if (!noEmailRes.ok) {
      expect(noEmailRes.error).toContain('contact e-mail is required');
    }

    // Single record lookup also fails with validation error and does not halt host
    const singleRes = await lookupUnpaywallForRecord(container, projectId, { recordId: recOaId });
    expect(singleRes.ok).toBe(false);
  });

  it('Section 3: selects PMC publishedVersion from oa_locations when best_oa_location has null url_for_pdf', async () => {
    updateUnpaywallConfig(container, { enabled: true, contactEmail: 'researcher@university.org' });
    setRecordDoi(recOaId, '10.1038/s41467-024-48133-3');

    const res = await lookupUnpaywallForRecord(container, projectId, { recordId: recOaId });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.value.retrieved).toBe(true);
    expect(res.value.outcome).toBe('SUCCESS');
    expect(res.value.oaUrl).toContain('pmc/articles/PMC11111111/pdf');

    // Verify detailJson stores version, host_type and license
    const events = container.fulltexts.listRetrievalEvents(projectId);
    const successEvent = events.find((e) => e.recordId === recOaId && e.status === 'RETRIEVED');
    expect(successEvent).toBeDefined();
    const detail = JSON.parse(successEvent!.detailJson);
    expect(detail.version).toBe('publishedVersion');
    expect(detail.host_type).toBe('repository');
    expect(detail.license).toBe('cc-by');
  });

  it('Section 3: never auto-attaches preprint and records OA preprint only with URL in worklist', async () => {
    updateUnpaywallConfig(container, { enabled: true, contactEmail: 'researcher@university.org' });
    setRecordDoi(recLandingId, '10.1101/preprint-study');

    const res = await lookupUnpaywallForRecord(container, projectId, { recordId: recLandingId });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.value.retrieved).toBe(false);
    expect(res.value.outcome).toBe('OA_PREPRINT_ONLY');
    expect(res.value.oaUrl).toContain('preprint.pdf');

    // Worklist CSV should reflect OA_PREPRINT_ONLY and include preprint URL
    const queueCsv = exportRetrievalQueueCsv(container, projectId);
    expect(queueCsv).toContain(recLandingId);
    expect(queueCsv).toContain('10.1101/preprint-study');
    expect(queueCsv).toContain(',SOUGHT,');
  });

  it('Section 3: falls through from HTML response to next candidate URL', async () => {
    updateUnpaywallConfig(container, { enabled: true, contactEmail: 'researcher@university.org' });
    setRecordDoi(recClosedId, '10.1000/html-fallback-paper');

    const res = await lookupUnpaywallForRecord(container, projectId, { recordId: recClosedId });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    // First candidate (publisher) returned HTML; second candidate (PMC) returned PDF and was attached!
    expect(res.value.retrieved).toBe(true);
    expect(res.value.outcome).toBe('SUCCESS');
    expect(res.value.oaUrl).toContain('PMC2222222');
  });

  it('Section 3: reports OA PDF not downloadable when all candidate downloads return HTML', async () => {
    updateUnpaywallConfig(container, { enabled: true, contactEmail: 'researcher@university.org' });
    setRecordDoi(recMissingId, '10.1000/html-only-paper');

    const res = await lookupUnpaywallForRecord(container, projectId, { recordId: recMissingId });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.value.retrieved).toBe(false);
    expect(res.value.outcome).toBe('OA_PDF_NOT_DOWNLOADABLE');
    expect(res.value.reason).toContain('OA PDF not downloadable');

    const queueCsv = exportRetrievalQueueCsv(container, projectId);
    expect(queueCsv).not.toContain(recMissingId);
    expect(queueCsv).toContain(recLandingId);
  });

  it('Section 2: captures error details, halts after 3 consecutive failures, and exports errors CSV', async () => {
    updateUnpaywallConfig(container, { enabled: true, contactEmail: 'researcher@university.org' });

    // Reset retrieval state so all records are eligible for batch lookup
    container.sqlite.prepare('DELETE FROM files WHERE project_id = ?').run(projectId);
    container.sqlite.prepare('DELETE FROM retrieval_events WHERE project_id = ?').run(projectId);

    // Set DOIs that trigger simulated 500 error consecutively on first 3 records
    setRecordDoi(recMissingId, '10.1000/error-1');
    setRecordDoi(recReadyId, '10.1000/error-2');
    setRecordDoi(recOaId, '10.1000/error-3');

    let progressCount = 0;
    const batchRes = await batchLookupUnpaywall(
      container, projectId, { delayMs: 0 },
      { onProgress: () => { progressCount++; }, shouldCancel: () => false }
    );
    expect(progressCount).toBeGreaterThanOrEqual(1);
    const cancelRes = await batchLookupUnpaywall(container, projectId, { delayMs: 0 }, { shouldCancel: () => true });
    expect(cancelRes.ok).toBe(true);
    expect(batchRes.ok).toBe(true);
    if (!batchRes.ok) return;

    const summary = batchRes.value;
    expect(summary.errors).toBeGreaterThanOrEqual(3);
    expect(summary.haltedHosts).toContain('api.unpaywall.org');
    expect(summary.message).toContain('Stopped requesting from host (api.unpaywall.org) after 3 consecutive errors');
    expect(summary.errorDetails).toBeDefined();
    expect(summary.errorDetails!.length).toBeGreaterThanOrEqual(3);

    const firstErr = summary.errorDetails![0]!;
    expect(firstErr.host).toBe('api.unpaywall.org');
    expect(firstErr.httpStatus).toBe(500);
    expect(firstErr.message).toContain('HTTP 500');

    // Export errors CSV directly
    const errorsCsv = exportRetrievalErrorsCsv(container, projectId);
    expect(errorsCsv).toContain('record_id,short_id,doi,host,http_status,error_message,attempted_at');
    expect(errorsCsv).toContain('api.unpaywall.org');
    expect(errorsCsv).toContain('500');

    // Queue CSV remains clean PDFish format without # UNPAYWALL ERRORS section
    const queueCsv = exportRetrievalQueueCsv(container, projectId);
    expect(queueCsv).not.toContain('# UNPAYWALL ERRORS');
  });

  it('Section 4: re-evaluates cached entries with oa_locations from landing to OA_PDF, and re-queries old cache without oa_locations', async () => {
    const cachingClient = new CachingUnpaywallClient(container.sqlite);

    // 1. Insert a cached row under old logic: is_oa = 0, but response_json contains full oa_locations with PMC PDF
    const doiReeval = '10.1038/s41467-cached-pmc';
    container.sqlite
      .prepare(
        `INSERT OR REPLACE INTO unpaywall_cache (doi, is_oa, oa_url, response_json, cached_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(
        doiReeval,
        0, // old logic recorded 0
        null,
        JSON.stringify({
          is_oa: true,
          best_oa_location: { url_for_pdf: null, version: 'publishedVersion' },
          oa_locations: [
            {
              url_for_pdf: 'https://ncbi.nlm.nih.gov/pmc/articles/PMC999/paper.pdf',
              version: 'publishedVersion',
              host_type: 'repository',
            },
          ],
        }),
        new Date().toISOString()
      );

    const reevalOutcome = await cachingClient.lookupOpenAccessByDoi({
      doi: doiReeval,
      contactEmail: 'researcher@university.org',
    });
    expect(reevalOutcome.isOpenAccess).toBe(true);
    expect(reevalOutcome.oaStatus).toBe('OA_PDF');
    expect(reevalOutcome.pdfUrl).toBe('https://ncbi.nlm.nih.gov/pmc/articles/PMC999/paper.pdf');

    // 2. Old cached row without oa_locations is NOT treated as definitively closed by isDoiCachedAsClosed
    const doiOldNoLocations = '10.1000/old-closed-no-locations';
    container.sqlite
      .prepare(
        `INSERT OR REPLACE INTO unpaywall_cache (doi, is_oa, oa_url, response_json, cached_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(
        doiOldNoLocations,
        0,
        null,
        JSON.stringify({ isOpenAccess: false, status: 'PAYWALLED' }),
        new Date().toISOString()
      );

    expect(cachingClient.isDoiCachedAsClosed(doiOldNoLocations)).toBe(false);
  });

  it('covers M5.13.2 folder preview matching and failed checks in acceptance', async () => {
    const { bulkMatchFullTextFolder, acceptFolderMatchProposals } = await import(
      '../use-cases/fulltext-folder-match'
    );
    const { getSystemStatus, updateSystemSettings } = await import(
      '../use-cases/system-use-cases'
    );

    // 1. Preview only matching
    const previewRes = await bulkMatchFullTextFolder(container, projectId, undefined, {
      previewOnly: true,
    });
    expect(previewRes.ok).toBe(true);

    // 2. Acceptance with corrupt file to hit store check failure branch
    const corruptFile = path.join(container.pdfLibraryDir!, 'corrupt-file.pdf');
    fs.writeFileSync(corruptFile, 'not-a-valid-pdf-content');
    const failedAccept = await acceptFolderMatchProposals(container, projectId, {
      folderPath: container.pdfLibraryDir,
      proposals: [
        { fileName: 'corrupt-file.pdf', recordId: recReadyId, matchedBy: 'RECORD_ID_FILENAME' },
      ],
    });
    expect(failedAccept.ok).toBe(true);
    if (failedAccept.ok) {
      expect(failedAccept.value.failedChecksCount).toBe(1);
      expect(failedAccept.value.failedChecks[0]?.fileName).toBe('corrupt-file.pdf');
    }

    // 3. System settings branches
    updateSystemSettings(container, { theme: 'dark' }); expect(getSystemStatus(container).settings.theme).toBe('dark');
    updateSystemSettings(container, { unpaywallEnabled: false, unpaywallEmail: ' test@example.org ' });
    const status2 = getSystemStatus(container);
    expect(status2.settings.unpaywallEnabled).toBe(false);
    expect(status2.settings.unpaywallEmail).toBe('test@example.org');

    // Test fallback when unpaywall_config is cleared
    container.appSettings.set('unpaywall_config', null as unknown as object, container.clock.nowIso());
    expect(getSystemStatus(container).settings.unpaywallEmail).toBe('test@example.org');

    const { getUnpaywallConfig, updateUnpaywallConfig } = await import('../use-cases/fulltext-use-cases');
    updateUnpaywallConfig(container, { enabled: true, contactEmail: 'test@unpaywall.org' }); expect(getUnpaywallConfig(container).contactEmail).toBe('test@unpaywall.org');
    updateUnpaywallConfig(container, { enabled: false, contactEmail: '' }); expect(getUnpaywallConfig(container).contactEmail).toBe('');
  });
});
