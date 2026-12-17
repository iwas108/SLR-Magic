import { afterEach, describe, expect, it } from 'vitest';
import { handlePostCodingAction } from '@/api/coding-handlers';
import { handlePostRunsAction } from '@/api/screening-handlers';
import { previewStage1Run } from '@/application/use-cases/run-preview-use-cases';
import { startStage1Run } from '@/application/use-cases/run-use-cases';
import { getSystemStatus } from '@/application/use-cases/system-use-cases';
import { createContainer } from '@/infra/container';
import { isE2eMode, getE2eProviders } from '@/infra/e2e-flag';
import { HttpPdfishClient } from '@/infra/pdfish/pdfish-client';
import { CachingUnpaywallClient } from '@/infra/unpaywall/unpaywall-client';

describe('M5.30 — mock & demo cleanup', () => {
  const originalSlrE2e = process.env.SLR_E2E;

  afterEach(() => {
    if (originalSlrE2e === undefined) {
      delete process.env.SLR_E2E;
    } else {
      process.env.SLR_E2E = originalSlrE2e;
    }
  });

  it('keeps e2eMode false and e2eProviders empty when SLR_E2E is unset or 0', async () => {
    delete process.env.SLR_E2E;
    expect(isE2eMode()).toBe(false);
    expect(getE2eProviders()).toEqual([]);

    const container = await createContainer({ dbPath: ':memory:' });
    const status = getSystemStatus(container);
    expect(status.e2eMode).toBe(false);
    expect(status.e2eProviders).toBeUndefined();
    container.close();

    process.env.SLR_E2E = '0';
    expect(isE2eMode()).toBe(false);
    expect(getE2eProviders()).toEqual([]);

    process.env.SLR_E2E = '1';
    expect(isE2eMode()).toBe(true);
    expect(getE2eProviders().map((p) => p.id)).toEqual(['MOCK']);
  });

  it('rejects MOCK provider on preview_run and start_run with HTTP 403 when SLR_E2E is unset', async () => {
    delete process.env.SLR_E2E;

    for (const action of ['preview_run', 'start_run'] as const) {
      const req = new Request('http://localhost/api/projects/proj-1/runs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          stage: 'STAGE_1',
          runKind: 'PILOT',
          protocolVersionId: 'proto-1',
          provider: 'MOCK',
          modelId: 'mock-stage1',
          thinkingLevel: 'LOW',
          targetScope: 'ALL_UNSCREENED',
          concurrency: 1,
          minDelayMs: 0,
          budgetCapUsd: 0,
        }),
      });
      const res = await handlePostRunsAction('proj-1', req);
      expect(res.status).toBe(403);
      const body = (await res.json()) as { error?: string };
      expect(body.error).toContain('SLR_E2E=1');
    }
  });

  it('rejects non-Gemini providers in application use-cases when allowMockProvider is false', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    const now = '2026-11-01T00:00:00.000Z';
    container.sqlite
      .prepare('INSERT INTO projects (id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run('proj-1', 'Test Project', '', now, now);
    container.sqlite
      .prepare(
        `INSERT INTO protocol_versions (
          id, project_id, version_number, semver, status,
          criteria_json, prompts_json, schemas_json, codebook_json, qa_thresholds_json,
          content_sha256, created_at
        ) VALUES (?, ?, 1, '1.0.0', 'FROZEN', '{}', '{}', '{}', '{}', '{}', 'sha1', ?)`
      )
      .run('proto-1', 'proj-1', now);
    const deps = { ...container, allowMockProvider: false };

    const previewRes = previewStage1Run(deps, 'proj-1', {
      protocolVersionId: 'proto-1',
      provider: 'MOCK',
      modelId: 'mock-stage1',
      thinkingLevel: 'LOW',
      targetScope: 'ALL_UNSCREENED',
    });
    expect(previewRes.ok).toBe(false);
    if (!previewRes.ok) {
      expect(previewRes.error).toContain('SLR_E2E=1');
    }

    const startRes = await startStage1Run(deps, 'proj-1', {
      protocolVersionId: 'proto-1',
      runKind: 'PILOT',
      provider: 'MOCK',
      modelId: 'mock-stage1',
      thinkingLevel: 'LOW',
      targetScope: 'ALL_UNSCREENED',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 0,
    });
    expect(startRes.ok).toBe(false);
    if (!startRes.ok) {
      expect(startRes.error).toContain('SLR_E2E=1');
    }

    container.close();
  });

  it('rejects removed legacy inline coding action "run" with HTTP 400', async () => {
    const req = new Request('http://localhost/api/projects/proj-1/coding', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'run',
        protocolVersionId: 'proto-1',
        modelId: 'mock-stage4-v2',
        thinkingLevel: 'HIGH',
        provider: 'MOCK',
      }),
    });
    const res = await handlePostCodingAction('proj-1', req);
    expect(res.status).toBe(400);
  });

  it('keeps historical MOCK runs readable with server-provided providerLabel "Mock (test)"', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    const now = '2026-11-01T00:00:00.000Z';
    container.sqlite
      .prepare('INSERT INTO projects (id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run('proj-hist-1', 'Historical Mock Run Project', '', now, now);
    container.sqlite
      .prepare(
        `INSERT INTO protocol_versions (
          id, project_id, version_number, semver, status,
          criteria_json, prompts_json, schemas_json, codebook_json, qa_thresholds_json,
          content_sha256, created_at
        ) VALUES (?, ?, 1, '1.0.0', 'FROZEN', '{}', '{}', '{}', '{}', '{}', 'sha1', ?)`
      )
      .run('proto-hist-1', 'proj-hist-1', now);
    container.sqlite
      .prepare(
        `INSERT INTO runs (
          id, project_id, protocol_version_id, stage, run_kind, provider, model_id,
          thinking_level, temperature, service_tier, max_output_tokens, stream,
          concurrency, min_delay_ms, budget_cap_usd, spent_usd, status,
          total_jobs, completed_jobs, failed_jobs, prompt_sha256, schema_sha256,
          model_data_sha256, created_at, started_at, finished_at
        ) VALUES (?, ?, ?, 'STAGE_1', 'PILOT', 'MOCK', 'mock-stage1', 'LOW', NULL, 'standard', 4096, 0,
                  1, 0, 0, 0, 'COMPLETED', 1, 1, 0, 'psha', 'ssha', 'mock', ?, ?, ?)`
      )
      .run('run-hist-mock-1', 'proj-hist-1', 'proto-hist-1', now, now, now);

    const runs = container.screening.listRuns('proj-hist-1');
    expect(runs).toHaveLength(1);
    expect(runs[0]?.provider).toBe('MOCK');
    expect(runs[0]?.providerLabel).toBe('Mock (test)');

    const found = container.screening.findRunById('proj-hist-1', 'run-hist-mock-1');
    expect(found?.providerLabel).toBe('Mock (test)');
    container.close();
  });

  it('fails clearly with a configuration error when PDFish or Unpaywall config is missing', async () => {
    const pdfish = new HttpPdfishClient();
    const conn = await pdfish.testConnection('');
    expect(conn.ok).toBe(false);
    expect(conn.message).toContain('not configured');

    expect(await pdfish.getRecord({ baseUrl: '', recordId: 'rec-1' })).toMatchObject({
      status: 'ERROR',
      reason: expect.stringMatching(/not configured/i),
    });
    await expect(pdfish.queryRecords({ baseUrl: '', recordIds: ['rec-1'] })).rejects.toThrow(/not configured/i);

    const container = await createContainer({ dbPath: ':memory:' });
    const unpaywall = new CachingUnpaywallClient(container.sqlite);
    await expect(unpaywall.lookupOpenAccessByDoi({ doi: '10.1000/test', contactEmail: '' })).rejects.toThrow(/Configure Unpaywall/i);
    container.close();
  });
});
