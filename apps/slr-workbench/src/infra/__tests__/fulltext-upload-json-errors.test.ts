import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createContainer, scheduleDeferredContainerClose, type AppContainer } from '@/infra/container';
import * as containerModule from '@/infra/container';
import { handleGetFullTextsWorkbench, handlePostFullTextsAction } from '@/api/fulltext-handlers';
import { enqueueOrRunViaWorker } from '@/api/worker-request-bridge';
import { GET as getSystemRequest, DELETE as deleteSystemRequest } from '@/app/api/system/requests/[id]/route';
import { parseFullTextActionResponse } from '@/ui/screens/fulltexts/useFullTextsWorkbench';
import { createManualRecord } from '@/application/use-cases/manual-and-v1-import-use-cases';
import { generateUlid } from '@/domain/shared/ulid';

describe('Full-text PDF upload JSON error boundaries and async behavior', () => {
  let container: AppContainer;

  beforeEach(async () => {
    container = await createContainer({ dbPath: ':memory:', isWorker: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    try {
      container.close();
    } catch {
      // ignore if already closed
    }
  });

  it('fulltext handlers return JSON { error } with status 500 on unhandled exceptions', async () => {
    const mockContainer = {
      projects: {
        findById: vi.fn().mockImplementation(() => {
          throw new Error('The database connection is not open');
        }),
      },
    } as unknown as AppContainer;
    vi.spyOn(containerModule, 'getDefaultContainer').mockResolvedValue(mockContainer);

    const getRes = await handleGetFullTextsWorkbench(
      'proj-1',
      new Request('http://localhost/api/projects/proj-1/fulltexts')
    );
    expect(getRes.status).toBe(500);
    expect(await getRes.json()).toEqual({ error: 'The database connection is not open' });

    const postRes = await handlePostFullTextsAction(
      'proj-1',
      new Request('http://localhost/api/projects/proj-1/fulltexts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'mark_not_retrieved', recordId: 'rec-1', reason: 'NO_ACCESS' }),
      })
    );
    expect(postRes.status).toBe(500);
    expect(await postRes.json()).toEqual({ error: 'The database connection is not open' });
  });

  it('enqueueOrRunViaWorker catches repository errors and malformed resultJson as 500 JSON', async () => {
    const brokenContainer = {
      geminiRequests: {
        findActiveRequestByKind: vi.fn().mockImplementation(() => {
          throw new Error('SQLite busy or closed');
        }),
      },
    } as unknown as AppContainer;

    const errRes = await enqueueOrRunViaWorker(brokenContainer, {
      projectId: 'proj-1',
      kind: 'RETRIEVAL_RUN_CHECKS',
      payload: {},
    });
    expect(errRes.status).toBe(500);
    expect(await errRes.json()).toEqual({ ok: false, error: 'SQLite busy or closed' });

    const malformedContainer = {
      clock: container.clock,
      geminiRequests: {
        findActiveRequestByKind: vi.fn().mockReturnValue({
          id: 'req-bad',
          projectId: 'proj-1',
          kind: 'RETRIEVAL_RUN_CHECKS',
          payloadJson: '{}',
          status: 'DONE',
          resultJson: '{bad-json',
          errorCode: null,
          errorMessage: null,
          createdAt: container.clock.nowIso(),
          startedAt: null,
          finishedAt: container.clock.nowIso(),
          claimedBy: null,
          claimedAt: null,
        }),
        getRequest: vi.fn().mockReturnValue({
          id: 'req-bad',
          projectId: 'proj-1',
          kind: 'RETRIEVAL_RUN_CHECKS',
          payloadJson: '{}',
          status: 'DONE',
          resultJson: '{bad-json',
          errorCode: null,
          errorMessage: null,
          createdAt: container.clock.nowIso(),
          startedAt: null,
          finishedAt: container.clock.nowIso(),
          claimedBy: null,
          claimedAt: null,
        }),
      },
    } as unknown as AppContainer;

    const badJsonRes = await enqueueOrRunViaWorker(malformedContainer, {
      projectId: 'proj-1',
      kind: 'RETRIEVAL_RUN_CHECKS',
      payload: {},
    });
    expect(badJsonRes.status).toBe(500);
    const badJsonBody = (await badJsonRes.json()) as { ok: boolean; error: string };
    expect(badJsonBody.ok).toBe(false);
    expect(badJsonBody.error).toContain('Invalid worker result JSON');
  });

  it('enqueueOrRunViaWorker does not deduplicate RETRIEVAL_ATTACH_MANUAL across active requests', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-attach-dedupe-'));
    const origPdfRoot = process.env.SLR_PDF_ROOT;
    process.env.SLR_PDF_ROOT = tmpDir;
    try {
      const now = container.clock.nowIso();
      container.projects.insert({ id: 'p-up', name: 'P', description: '', createdAt: now, updatedAt: now });
      const recRes = createManualRecord(container, 'p-up', { title: 'Test Upload Record', doi: '10.1000/up' });
      expect(recRes.ok).toBe(true);
      const recordId = recRes.ok ? recRes.value.recordId! : '';

      const firstId = generateUlid(container.clock.nowMs(), container.clock.randomBytes(10));
      container.geminiRequests.enqueueRequest({
        id: firstId,
        projectId: 'p-up',
        kind: 'RETRIEVAL_ATTACH_MANUAL',
        payloadJson: JSON.stringify({ recordId, fileName: 'old.pdf', rawContent: '%PDF-1.4 old' }),
        createdAt: now,
      });

      const res = await enqueueOrRunViaWorker(container, {
        projectId: 'p-up',
        kind: 'RETRIEVAL_ATTACH_MANUAL',
        payload: { recordId, fileName: 'new.pdf', rawContent: '%PDF-1.4 new' },
        isAsync: true,
      });
      expect(res.status).toBe(202);
      const body = (await res.json()) as { accepted: boolean; requestId: string };
      expect(body.accepted).toBe(true);
      expect(body.requestId).not.toBe(firstId);
    } finally {
      if (origPdfRoot !== undefined) process.env.SLR_PDF_ROOT = origPdfRoot;
      else delete process.env.SLR_PDF_ROOT;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('/api/system/requests/[id] strips large manual upload payloadJson and returns JSON 500 on error', async () => {
    const now = container.clock.nowIso();
    container.projects.insert({ id: 'p-poll', name: 'P', description: '', createdAt: now, updatedAt: now });
    const reqId = generateUlid(container.clock.nowMs(), container.clock.randomBytes(10));
    container.geminiRequests.enqueueRequest({
      id: reqId,
      projectId: 'p-poll',
      kind: 'RETRIEVAL_ATTACH_MANUAL',
      payloadJson: JSON.stringify({ recordId: 'rec-1', fileName: 'big.pdf', rawContent: 'data:application/pdf;base64,AAAA' }),
      createdAt: now,
    });
    vi.spyOn(containerModule, 'getDefaultContainer').mockResolvedValue(container);

    const pollRes = await getSystemRequest(
      new Request(`http://localhost/api/system/requests/${reqId}`),
      { params: Promise.resolve({ id: reqId }) }
    );
    expect(pollRes.status).toBe(200);
    const pollJson = (await pollRes.json()) as { ok: boolean; request: { payloadJson: string; status: string } };
    expect(pollJson.ok).toBe(true);
    expect(pollJson.request.payloadJson).toBe('');
    expect(pollJson.request.status).toBe('QUEUED');

    vi.spyOn(containerModule, 'getDefaultContainer').mockRejectedValue(new Error('Container init failed'));
    const getErr = await getSystemRequest(
      new Request(`http://localhost/api/system/requests/${reqId}`),
      { params: Promise.resolve({ id: reqId }) }
    );
    expect(getErr.status).toBe(500);
    expect(await getErr.json()).toEqual({ ok: false, error: 'Container init failed' });

    const delErr = await deleteSystemRequest(
      new Request(`http://localhost/api/system/requests/${reqId}`, { method: 'DELETE' }),
      { params: Promise.resolve({ id: reqId }) }
    );
    expect(delErr.status).toBe(500);
    expect(await delErr.json()).toEqual({ ok: false, error: 'Container init failed' });
  });

  it('parseFullTextActionResponse safely handles empty, HTML, and valid JSON responses', async () => {
    const emptyRes = await parseFullTextActionResponse(new Response(null, { status: 500 }));
    expect(emptyRes.data).toBeNull();
    expect(emptyRes.parseError).toBe('Server returned an empty response (HTTP 500).');

    const htmlRes = await parseFullTextActionResponse(new Response('<html>502 Bad Gateway</html>', { status: 502 }));
    expect(htmlRes.data).toBeNull();
    expect(htmlRes.parseError).toContain('Server returned non-JSON response (HTTP 502)');

    const okRes = await parseFullTextActionResponse<{ requestId: string }>(
      Response.json({ accepted: true, requestId: 'req-123' }, { status: 202 })
    );
    expect(okRes.parseError).toBeNull();
    expect(okRes.data?.requestId).toBe('req-123');
  });

  it('scheduleDeferredContainerClose keeps replaced container open until delay expires', async () => {
    vi.useFakeTimers();
    const close = vi.fn();
    const fakeContainer = { close } as unknown as AppContainer;
    scheduleDeferredContainerClose(Promise.resolve(fakeContainer), 65_000);
    await Promise.resolve();
    expect(close).not.toHaveBeenCalled();

    vi.advanceTimersByTime(64_999);
    expect(close).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(close).toHaveBeenCalledTimes(1);
  });
});
