import { describe, expect, it } from 'vitest';
import { pollGeminiRequest } from '@/ui/screens/screening/poll-request';

describe('M4.3.3 pollGeminiRequest helper', () => {
  it('reports a request done after 2 s within 3 s', async () => {
    const start = Date.now();
    const mockFetch = (async () => {
      const elapsed = Date.now() - start;
      if (elapsed < 2000) {
        return {
          ok: true,
          json: async () => ({
            request: {
              status: 'RUNNING',
              resultJson: JSON.stringify({ countedRecords: 1, totalRecords: 2 }),
            },
          }),
        } as unknown as Response;
      }
      return {
        ok: true,
        json: async () => ({
          request: {
            status: 'DONE',
            resultJson: JSON.stringify({ isComplete: true, countedRecords: 2, totalRecords: 2 }),
          },
        }),
      } as unknown as Response;
    }) as typeof fetch;

    const t0 = Date.now();
    const res = await pollGeminiRequest<{ isComplete: boolean; countedRecords: number; totalRecords: number }>(
      'req-timing-1',
      {
        maxWaitMs: 10000,
        intervalMs: 1000,
        fetchFn: mockFetch,
      }
    );
    const duration = Date.now() - t0;

    expect(res.ok).toBe(true);
    expect(res.result).toEqual({ isComplete: true, countedRecords: 2, totalRecords: 2 });
    expect(duration).toBeGreaterThanOrEqual(1900);
    expect(duration).toBeLessThan(3000);
  });

  it('reports "still running in the worker; check again" on wait end', async () => {
    const mockFetch = (async () => ({
      ok: true,
      json: async () => ({
        request: {
          status: 'RUNNING',
        },
      }),
    })) as unknown as typeof fetch;

    const res = await pollGeminiRequest('req-timeout-1', {
      maxWaitMs: 150,
      intervalMs: 50,
      fetchFn: mockFetch,
    });

    expect(res.ok).toBe(false);
    expect(res.error).toBe('still running in the worker; check again');
    expect(res.errorCode).toBe('TIMEOUT');
  });

  it('notifies onProgress with countedRecords and totalRecords while running', async () => {
    const progressEvents: Array<{ status: string; countedRecords?: number; totalRecords?: number }> = [];
    let callCount = 0;

    const mockFetch = (async () => {
      callCount++;
      if (callCount === 1) {
        return {
          ok: true,
          json: async () => ({
            request: {
              status: 'RUNNING',
              resultJson: JSON.stringify({ countedRecords: 3, totalRecords: 10 }),
            },
          }),
        } as unknown as Response;
      }
      return {
        ok: true,
        json: async () => ({
          request: {
            status: 'DONE',
            resultJson: JSON.stringify({ isComplete: true, countedRecords: 10, totalRecords: 10 }),
          },
        }),
      } as unknown as Response;
    }) as typeof fetch;

    const res = await pollGeminiRequest('req-prog-1', {
      maxWaitMs: 5000,
      intervalMs: 50,
      onProgress: (p) => {
        progressEvents.push({
          status: p.status,
          countedRecords: p.countedRecords,
          totalRecords: p.totalRecords,
        });
      },
      fetchFn: mockFetch,
    });

    expect(res.ok).toBe(true);
    expect(progressEvents.length).toBeGreaterThanOrEqual(1);
    expect(progressEvents[0]).toEqual({
      status: 'RUNNING',
      countedRecords: 3,
      totalRecords: 10,
    });
  });

  it('handles FAILED request and returns error details', async () => {
    const mockFetch = (async () => ({
      ok: true,
      json: async () => ({
        request: {
          status: 'FAILED',
          errorCode: 'REFRESH_FAILED',
          errorMessage: 'Worker had network error',
        },
      }),
    })) as unknown as typeof fetch;

    const res = await pollGeminiRequest('req-fail-1', {
      maxWaitMs: 1000,
      intervalMs: 50,
      fetchFn: mockFetch,
    });

    expect(res.ok).toBe(false);
    expect(res.error).toBe('Worker had network error');
    expect(res.errorCode).toBe('REFRESH_FAILED');
  });
});
