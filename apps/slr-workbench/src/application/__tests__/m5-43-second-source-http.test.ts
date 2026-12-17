import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { HttpSecondSourceClient } from '@/infra/citations/second-source-client';

function jsonResponse(body: unknown, status = 200, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...(headers ?? {}) },
  });
}

describe('M5.43 migration 0033 and HttpSecondSourceClient', () => {
  it('includes snowball_fetch_runs and snowball_raw_responses tables in v2 baseline schema', () => {
    const sqlText = fs.readFileSync(
      path.join(process.cwd(), 'drizzle', '0000_v2_baseline.sql'),
      'utf8'
    );
    expect(sqlText).toContain('CREATE TABLE `snowball_fetch_runs`');
    expect(sqlText).toContain('CREATE TABLE `snowball_raw_responses`');
  });

  it('refuses live calls in test env when fetchFn is not injected', () => {
    expect(() => new HttpSecondSourceClient()).toThrow(/disabled in tests/i);
  });

  it('enforces OpenCitations <=180 req/min spacing, S2 429 Retry-After backoff, and optional headers without leaking secrets in URL', async () => {
    let clockMs = 1_000;
    const sleeps: number[] = [];
    const calls: Array<{ url: string; headers: Headers }> = [];
    let s2Attempts = 0;

    const client = new HttpSecondSourceClient({
      nowMsFn: () => clockMs,
      sleepFn: async (ms) => {
        sleeps.push(ms);
        clockMs += ms;
      },
      openCitationsMinIntervalMs: 340,
      semanticScholarMinIntervalMs: 1050,
      crossrefMinIntervalMs: 150,
      baseBackoffMs: 500,
      fetchFn: async (input, init) => {
        const url = typeof input === 'string' ? input : input.toString();
        const headers = new Headers(init?.headers);
        calls.push({ url, headers });
        if (url.includes('api.opencitations.net')) {
          return jsonResponse([{ cited: 'doi:10.1000/ref1', creation: '2022' }]);
        }
        if (url.includes('api.semanticscholar.org') && url.includes('/references?')) {
          s2Attempts += 1;
          if (s2Attempts === 1) {
            return jsonResponse({ message: 'Too Many Requests' }, 429, { 'retry-after': '2' });
          }
          if (s2Attempts === 2) {
            return jsonResponse(
              { data: [{ citedPaper: { externalIds: { DOI: '10.1000/p1' } } }], next: 1 },
              200
            );
          }
          return jsonResponse({ data: [{ citedPaper: { externalIds: { DOI: '10.1000/p2' } } }] }, 200);
        }
        if (url.includes('api.semanticscholar.org/graph/v1/paper/batch')) {
          return jsonResponse([{ externalIds: { DOI: '10.1000/p1' }, title: 'Batch Paper' }]);
        }
        return jsonResponse({ message: { DOI: '10.1000/cr1', title: ['CR Paper'], type: 'journal-article' } });
      },
    });

    await client.fetchOpenCitationsEdges({ seedDoi: '10.1000/s1', direction: 'BACKWARD', accessToken: 'oc-secret' });
    clockMs += 100; // elapsed < 340ms -> client must sleep 240ms to keep <=180 req/min
    await client.fetchOpenCitationsEdges({ seedDoi: '10.1000/s1', direction: 'FORWARD' });

    const s2Res = await client.fetchSemanticScholarEdges({ seedDoi: '10.1000/s1', direction: 'BACKWARD' });
    await client.fetchSemanticScholarBatchMetadata({ dois: ['10.1000/p1'], apiKey: 's2-secret' });
    const crRes = await client.fetchCrossrefWork({ doi: '10.1000/cr1', contactEmail: 'team@example.org' });

    expect(sleeps).toContain(240); // OpenCitations rate limit enforced
    expect(sleeps).toContain(2000); // S2 Retry-After 2s honored
    expect(calls[0]!.headers.get('authorization')).toBe('oc-secret');
    expect(calls[0]!.url).not.toContain('oc-secret');
    expect(calls[1]!.headers.get('authorization')).toBeNull();
    expect(s2Res).toHaveLength(2);
    expect(calls[3]!.headers.get('x-api-key')).toBeNull();
    const s2BatchCall = calls.find((c) => c.url.includes('/paper/batch'));
    expect(s2BatchCall?.headers.get('x-api-key')).toBe('s2-secret');
    expect(s2BatchCall?.url).not.toContain('s2-secret');
    expect(crRes.requestUrl).toContain('mailto=team%40example.org');
  });

  it('uses exponential backoff when Retry-After is absent and returns structured error after max retries', async () => {
    const sleeps: number[] = [];
    const client = new HttpSecondSourceClient({
      nowMsFn: () => 1_000,
      sleepFn: async (ms) => {
        sleeps.push(ms);
      },
      openCitationsMinIntervalMs: 0,
      maxRetries: 2,
      baseBackoffMs: 100,
      fetchFn: async () => jsonResponse({ error: 'rate limit' }, 429),
    });

    const res = await client.fetchOpenCitationsEdges({ seedDoi: '10.1000/fail', direction: 'BACKWARD' });
    expect(res.httpStatus).toBe(429);
    expect(res.error).toBe('OPENCITATIONS HTTP 429');
    expect(sleeps).toEqual([100, 200]);
  });
});
