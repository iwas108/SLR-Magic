import { describe, expect, it, vi } from 'vitest';
import * as containerModule from '@/infra/container';
import {
  handleDiffProtocols,
  handleExportProtocol,
  handleListProtocols,
  handlePatchProtocolVersion,
  handlePostProtocol,
} from '@/api/protocol-handlers';

describe('Protocol API error handlers (M4.1.10 Item 9)', () => {
  it('returns JSON { error: message } with status 500 on unhandled exceptions in all protocol routes', async () => {
    // Mock container to throw on repository calls
    const mockContainer = {
      protocols: {
        listByProject: vi.fn().mockImplementation(() => {
          throw new Error('Database connection failed');
        }),
        findById: vi.fn().mockImplementation(() => {
          throw new Error('Database connection failed');
        }),
      },
      projects: {
        findById: vi.fn().mockImplementation(() => {
          throw new Error('Database connection failed');
        }),
      },
    } as unknown as containerModule.AppContainer;

    vi.spyOn(containerModule, 'getDefaultContainer').mockResolvedValue(mockContainer);

    // 1. handleListProtocols
    const listRes = await handleListProtocols('proj-1');
    expect(listRes.status).toBe(500);
    const listJson = await listRes.json();
    expect(listJson).toEqual({ error: 'Database connection failed' });

    // 2. handlePostProtocol
    const postReq = new Request('http://localhost/api/projects/proj-1/protocol', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'seed_from_docs' }),
    });
    const postRes = await handlePostProtocol('proj-1', postReq);
    expect(postRes.status).toBe(500);
    const postJson = await postRes.json();
    expect(postJson).toEqual({ error: 'Database connection failed' });

    // 3. handlePatchProtocolVersion
    const patchReq = new Request('http://localhost/api/projects/proj-1/protocol/v1', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'freeze' }),
    });
    const patchRes = await handlePatchProtocolVersion('proj-1', 'v1', patchReq);
    expect(patchRes.status).toBe(500);
    const patchJson = await patchRes.json();
    expect(patchJson).toEqual({ error: 'Database connection failed' });

    // 4. handleDiffProtocols
    const diffReq = new Request('http://localhost/api/projects/proj-1/protocol/diff?baseId=v1&targetId=v2');
    const diffRes = await handleDiffProtocols('proj-1', diffReq);
    expect(diffRes.status).toBe(500);
    const diffJson = await diffRes.json();
    expect(diffJson).toEqual({ error: 'Database connection failed' });

    // 5. handleExportProtocol
    const exportReq = new Request('http://localhost/api/projects/proj-1/protocol/v1/export?format=json');
    const exportRes = await handleExportProtocol('proj-1', 'v1', exportReq);
    expect(exportRes.status).toBe(500);
    const exportJson = await exportRes.json();
    expect(exportJson).toEqual({ error: 'Database connection failed' });

    vi.restoreAllMocks();
  });
});
