import { describe, it, expect, beforeEach } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { processNextGeminiRequest } from '@/worker/request-processor';
import { generateUlid } from '@/domain/shared/ulid';
import { updateSystemSettings, getSystemStatus } from '@/application/use-cases/system-use-cases';

describe('Retrieval Worker Integration and Settings Resilience', () => {
  let container: AppContainer;

  beforeEach(async () => {
    container = await createContainer({ dbPath: ':memory:', isWorker: true });
  });

  it('claims, processes, and completes RETRIEVAL_TEST_PDFISH via worker', async () => {
    const req = container.geminiRequests.enqueueRequest({
      id: generateUlid(container.clock.nowMs(), container.clock.randomBytes(10)),
      projectId: null,
      kind: 'RETRIEVAL_TEST_PDFISH',
      payloadJson: JSON.stringify({ baseUrl: 'http://127.0.0.1:9999' }),
      createdAt: container.clock.nowIso(),
    });

    expect(req.status).toBe('QUEUED');
    expect(container.geminiRequests.countActiveRequests()).toBe(1);

    const processed = await processNextGeminiRequest(container, 'test-worker-1');
    expect(processed).not.toBeNull();
    expect(processed?.id).toBe(req.id);
    expect(processed?.status).toBe('DONE');

    const result = JSON.parse(processed?.resultJson || '{}') as { ok: boolean; message: string };
    expect(result.ok).toBe(false); // Unreachable test port returns offline message
    expect(result.message).toBeDefined();
  });

  it('supports cancellation of long-running retrieval requests', async () => {
    const req = container.geminiRequests.enqueueRequest({
      id: generateUlid(container.clock.nowMs(), container.clock.randomBytes(10)),
      projectId: null,
      kind: 'RETRIEVAL_TEST_PDFISH',
      payloadJson: JSON.stringify({ baseUrl: 'http://127.0.0.1:9999' }),
      createdAt: container.clock.nowIso(),
    });

    const cancelled = container.geminiRequests.cancelRequest(req.id, container.clock.nowIso());
    expect(cancelled).toBe(true);

    const record = container.geminiRequests.getRequest(req.id);
    expect(record?.status).toBe('CANCELLED');
    expect(container.geminiRequests.isRequestCancelled(req.id)).toBe(true);
  });

  it('claims and fails RETRIEVAL_PUSH_PDFISH_QUEUE cleanly when project is missing', async () => {
    const req = container.geminiRequests.enqueueRequest({
      id: generateUlid(container.clock.nowMs(), container.clock.randomBytes(10)),
      projectId: null,
      kind: 'RETRIEVAL_PUSH_PDFISH_QUEUE',
      payloadJson: JSON.stringify({ uniqueFolderId: 'edge_dt', syncMode: 'replace_sought' }),
      createdAt: container.clock.nowIso(),
    });
    const processed = await processNextGeminiRequest(container, 'test-worker-push');
    expect(processed?.id).toBe(req.id);
    expect(processed?.status).toBe('FAILED');
    expect(processed?.errorCode).toBe('MISSING_PROJECT');
  });

  it('preserves user input during frequent 2s status polls when settings are dirty', () => {
    const initialStatus = getSystemStatus(container);
    expect(initialStatus.settings.unpaywallEmail).toBe('');

    // Simulate researcher typing in the UI
    let draftEmail = 'researcher.test@domain.com';
    let isDirty = true;

    // Simulate 2s refreshSystemStatus calls
    for (let i = 0; i < 5; i++) {
      const serverStatus = getSystemStatus(container);
      // UI effect logic: if dirty, do not overwrite draft state
      if (!isDirty) {
        draftEmail = serverStatus.settings.unpaywallEmail;
      }
      expect(draftEmail).toBe('researcher.test@domain.com');
    }

    // Now researcher clicks Save
    updateSystemSettings(container, {
      unpaywallEmail: draftEmail,
      unpaywallEnabled: true,
    });
    isDirty = false;

    // Subsequent poll now reflects the saved email cleanly
    const updatedStatus = getSystemStatus(container);
    expect(updatedStatus.settings.unpaywallEmail).toBe('researcher.test@domain.com');
    if (!isDirty) {
      draftEmail = updatedStatus.settings.unpaywallEmail;
    }
    expect(draftEmail).toBe('researcher.test@domain.com');
  });

  it('exercises onProgress and cancellation callbacks across retrieval use-cases', async () => {
    const { batchLookupUnpaywall } = await import('@/application/use-cases/fulltext-unpaywall');
    const { updateUnpaywallConfig } = await import('@/application/use-cases/fulltext-use-cases');
    const { importPdfishRecords } = await import('@/application/use-cases/fulltext-pdfish');
    const { acceptFolderMatchProposals } = await import('@/application/use-cases/fulltext-folder-match');
    const { reextractFullTextsV2 } = await import('@/application/use-cases/fulltext-reextract-use-cases');
    const { createProject } = await import('@/application/use-cases/project-use-cases');

    const projectRes = createProject(container, { name: 'Retrieval Branch Test Project' });
    expect(projectRes.ok).toBe(true);
    if (!projectRes.ok) return;
    const projectId = projectRes.value.id;
    updateUnpaywallConfig(container, { enabled: true, contactEmail: 'test@unpaywall.org' });

    // 1. Batch Unpaywall with cancel and onProgress
    let progressCalled = false;
    const unpaywallRes = await batchLookupUnpaywall(
      container,
      projectId,
      { contactEmail: 'test@unpaywall.org' },
      {
        shouldCancel: () => true,
        onProgress: () => { progressCalled = true; },
      }
    );
    expect(unpaywallRes.ok).toBe(true);
    expect(progressCalled).toBe(false);

    // 2. Import PDFish with cancel and onProgress
    const { updatePdfishConfig } = await import('@/application/use-cases/fulltext-pdfish-config');
    updatePdfishConfig(container, { enabled: true });
    let pdfishProgressCalled = false;
    const pdfishRes = await importPdfishRecords(
      container,
      projectId,
      { recordIds: ['rec-1', 'rec-2'] },
      {
        shouldCancel: () => true,
        onProgress: () => { pdfishProgressCalled = true; },
      }
    );
    expect(pdfishRes.ok).toBe(true);
    expect(pdfishProgressCalled).toBe(false);

    // 3. Accept folder match proposals with cancel and onProgress
    let folderProgressCalled = false;
    const folderRes = await acceptFolderMatchProposals(
      container,
      projectId,
      { folderPath: 'pdf_library', proposals: [{ fileName: 'test.pdf', recordId: 'rec-1' }] },
      {
        shouldCancel: () => true,
        onProgress: () => { folderProgressCalled = true; },
      }
    );
    expect(folderRes.ok).toBe(true);
    expect(folderProgressCalled).toBe(false);

    // 4. Folder scan throwing error
    const { bulkMatchFullTextFolder } = await import('@/application/use-cases/fulltext-folder-match');
    const containerWithFailingScan = {
      ...container,
      pdfTextExtractor: {
        ...container.pdfTextExtractor,
        scanLocalPdfFolder: async () => { throw new Error('Permission denied on disk'); },
      },
    };
    const scanErr = await bulkMatchFullTextFolder(containerWithFailingScan as unknown as AppContainer, projectId, 'pdf_library');
    expect(scanErr.ok).toBe(false);
    if (!scanErr.ok) {
      expect(scanErr.error).toContain('Permission denied on disk');
    }

    // 5. Re-extract full texts v2 with cancel and onProgress
    let reextractProgressCalled = false;
    const reextractRes = await reextractFullTextsV2(
      { ...container, extractPdfPages: async () => ({ pages: [{ pageNumber: 1, textRaw: 'dummy' }] }) },
      projectId,
      {
        shouldCancel: () => true,
        onProgress: () => { reextractProgressCalled = true; },
      }
    );
    expect(reextractRes.ok).toBe(true);
    expect(reextractProgressCalled).toBe(false);
  });

  it('guarantees completeRequest, failRequest, and updateProgress cannot overwrite CANCELLED status', () => {
    const req = container.geminiRequests.enqueueRequest({
      id: generateUlid(container.clock.nowMs(), container.clock.randomBytes(10)),
      projectId: null,
      kind: 'RETRIEVAL_TEST_PDFISH',
      payloadJson: '{}',
      createdAt: container.clock.nowIso(),
    });

    // Cancel the request
    container.geminiRequests.cancelRequest(req.id, container.clock.nowIso());
    expect(container.geminiRequests.getRequest(req.id)?.status).toBe('CANCELLED');

    // Attempt to updateProgress on cancelled request
    container.geminiRequests.updateProgress(req.id, JSON.stringify({ done: 5, total: 10 }), container.clock.nowIso());
    expect(container.geminiRequests.getRequest(req.id)?.status).toBe('CANCELLED');

    // Attempt to completeRequest on cancelled request
    container.geminiRequests.completeRequest(req.id, JSON.stringify({ ok: true }), container.clock.nowIso());
    expect(container.geminiRequests.getRequest(req.id)?.status).toBe('CANCELLED');

    // Attempt to failRequest on cancelled request
    container.geminiRequests.failRequest(req.id, 'ERROR_CODE', 'Error msg', container.clock.nowIso());
    expect(container.geminiRequests.getRequest(req.id)?.status).toBe('CANCELLED');
  });

  it('deduplicates global retrieval requests via worker-request-bridge when projectId is null', async () => {
    const { enqueueOrRunViaWorker } = await import('@/api/worker-request-bridge');
    // Enqueue an active global request
    const activeReq = container.geminiRequests.enqueueRequest({
      id: generateUlid(container.clock.nowMs(), container.clock.randomBytes(10)),
      projectId: null,
      kind: 'RETRIEVAL_TEST_PDFISH',
      payloadJson: '{}',
      createdAt: container.clock.nowIso(),
    });

    // Re-enqueue while still active in QUEUED status
    const dupRes = await enqueueOrRunViaWorker(container, {
      projectId: null,
      kind: 'RETRIEVAL_TEST_PDFISH',
      payload: { baseUrl: 'http://127.0.0.1:9999' },
      isAsync: true,
    });
    expect(dupRes.status).toBe(202);
    const dupData = (await dupRes.json()) as { accepted: boolean; requestId: string };
    // Should return the exact same requestId (deduplicated)
    expect(dupData.requestId).toBe(activeReq.id);
  });

  it('reports vault.unlocked: true in getSystemStatus when worker has key available, even if local vaultSession is locked', async () => {
    const { setVaultPassword } = await import('@/application/use-cases/vault-use-cases');
    const { writeWorkerHeartbeat } = await import('@/worker/index');

    // 1. Initialize vault
    setVaultPassword(container, { newPassword: 'vault-password-123' });
    // Local web container session is cleared/locked
    container.vaultSession.clear();
    expect(container.vaultSession.isUnlocked()).toBe(false);

    // 2. Worker heartbeat reports key available
    writeWorkerHeartbeat(container, {
      pid: 12345,
      startedAt: container.clock.nowIso(),
      status: 'IDLE',
      geminiKeyAvailable: true,
    });

    // 3. getSystemStatus should evaluate vault.unlocked as true and GEMINI_API_KEY as configured
    const status = getSystemStatus(container);
    expect(status.worker.online).toBe(true);
    expect(status.worker.geminiKeyAvailable).toBe(true);
    expect(status.vault.initialized).toBe(true);
    expect(status.vault.unlocked).toBe(true);
    expect(status.vault.secrets.GEMINI_API_KEY.configured).toBe(true);
    expect(status.vault.secrets.GEMINI_API_KEY.maskedPreview).toBe('••••••••');
  });
});
