import { describe, expect, it, afterEach } from 'vitest';
import { handlePostValidationAction } from '@/api/validation-handlers';
import type { AppContainer } from '@/infra/container';

describe('M5.24.1 — seed_blind_coding_sample E2E environment gate', () => {
  const originalSlrE2e = process.env.SLR_E2E;

  afterEach(() => {
    if (originalSlrE2e === undefined) {
      delete process.env.SLR_E2E;
    } else {
      process.env.SLR_E2E = originalSlrE2e;
    }
  });

  it('refuses seed_blind_coding_sample with HTTP 403 when SLR_E2E is not set to 1', async () => {
    delete process.env.SLR_E2E;
    const req = new Request('http://localhost/api/projects/proj-1/validation', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'seed_blind_coding_sample',
        targetSize: 8,
        seed: 'test-seed',
      }),
    });

    const res = await handlePostValidationAction('proj-1', req, {} as AppContainer);
    expect(res.status).toBe(403);
    const body = (await res.json()) as { error?: string };
    expect(body.error).toContain('Seed actions are only permitted when SLR_E2E=1.');
  });

  it('refuses seed_blind_coding_sample with HTTP 403 when SLR_E2E is 0', async () => {
    process.env.SLR_E2E = '0';
    const req = new Request('http://localhost/api/projects/proj-1/validation', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'seed_blind_coding_sample',
        targetSize: 8,
        seed: 'test-seed',
      }),
    });

    const res = await handlePostValidationAction('proj-1', req, {} as AppContainer);
    expect(res.status).toBe(403);
  });
});
