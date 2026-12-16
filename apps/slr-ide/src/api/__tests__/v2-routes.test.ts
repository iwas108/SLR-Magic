import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createManualRecord } from '@/application/use-cases/manual-and-v1-import-use-cases';
import { createProject } from '@/application/use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '@/application/use-cases/protocol-use-cases';
import { createContainer, type AppContainer } from '@/infra/container';
import {
  handleExportArchiveV2,
  handleExportViewerSnapshotV2,
  handleImportArchiveV2,
} from '../v2-archive-handlers';
import { handleTrackBAction, handleTrackBCohort } from '../v2-hitl-handlers';
import { handleConfigureHosting, handleRcloneSync } from '../v2-hosting-sync-handlers';

let activeContainer: AppContainer;

vi.mock('@/infra/container', async () => {
  const actual = await vi.importActual<typeof import('@/infra/container')>('@/infra/container');
  return {
    ...actual,
    getDefaultContainer: async () => activeContainer,
  };
});

describe('v2.0 API Route Handlers', () => {
  beforeEach(async () => {
    activeContainer = await createContainer({ dbPath: ':memory:' });
  });

  afterEach(async () => {
    await activeContainer.close();
  });

  it('returns 404 for unknown project on hosting, archive-v2, and track-b cohort', async () => {
    const missingId = '01J00000000000000000000000';
    const hostRes = await handleConfigureHosting(
      new Request('http://127.0.0.1/api/hosting', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mode: 'loopback', port: 3000, lanWarningAcknowledged: false }),
      }),
      missingId,
    );
    expect(hostRes.status).toBe(404);

    const archiveRes = await handleExportArchiveV2(missingId);
    expect(archiveRes.status).toBe(404);

    const cohortRes = await handleTrackBCohort(
      new Request(`http://127.0.0.1/api/hitl/track-b?protocolVersionId=p1&stage=2`),
      missingId,
    );
    expect(cohortRes.status).toBe(404);
  });

  it('enforces LAN acknowledgment and disabled-by-default rclone guard', async () => {
    const proj = createProject(activeContainer, { name: 'API Route Test' });
    if (!proj.ok) throw new Error('Project creation failed');

    const deniedLan = await handleConfigureHosting(
      new Request('http://127.0.0.1/api/hosting', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mode: 'lan', port: 3001, lanWarningAcknowledged: false }),
      }),
      proj.value.id,
    );
    expect(deniedLan.status).toBe(400);

    const allowedLan = await handleConfigureHosting(
      new Request('http://127.0.0.1/api/hosting', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mode: 'lan', port: 3001, lanWarningAcknowledged: true }),
      }),
      proj.value.id,
    );
    expect(allowedLan.status).toBe(200);
    const allowedBody = (await allowedLan.json()) as { binding: { host: string; port: number } };
    expect(allowedBody.binding).toEqual({ host: '0.0.0.0', port: 3001, mode: 'lan' });

    const disabledRclone = await handleRcloneSync(
      new Request('http://127.0.0.1/api/sync/rclone', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          config: { enabled: false, remoteName: 'gdrive', remotePath: 'slr', mode: 'DRY_RUN' },
        }),
      }),
      proj.value.id,
    );
    expect(disabledRclone.status).toBe(400);
  });

  it('exports/imports .slr-archive v2.0, exports .slr-viewer v2.0, and isolates AI proposals in Track B', async () => {
    const proj = createProject(activeContainer, { name: 'Portability & HITL' });
    if (!proj.ok) throw new Error('Project creation failed');
    const seed = seedProtocolFromDocs(activeContainer, proj.value.id);
    if (!seed.ok) throw new Error('Seed failed');
    const frozen = freezeProtocol(activeContainer, proj.value.id, seed.value.id);
    if (!frozen.ok) throw new Error('Freeze failed');

    const rec = createManualRecord(activeContainer, proj.value.id, {
      title: 'Clinical Trial Alpha',
      authors: 'Alice',
      year: '2025',
      doi: '10.1000/alpha',
      abstract: 'RCT abstract',
    });
    if (!rec.ok || !rec.value.recordId) throw new Error('Record failed');

    activeContainer.llmProposals.insertProposal(proj.value.id, {
      id: 'prop-1',
      projectId: proj.value.id,
      paperId: rec.value.recordId,
      protocolVersionId: seed.value.id,
      stage: 2,
      modelProfileId: 'ollama-qwen',
      runGroupId: 'rg-1',
      authority: 'PROPOSAL',
      decision: 'INCLUDE',
      rationale: 'Meets criteria',
      extracted: {},
      quality: {},
      quoteSpans: [{ fieldKey: 'ic1', pageNumber: 1, quoteText: 'RCT abstract', verified: true }],
      groundingStatus: 'VERIFIED',
      schemaValid: true,
      tokenUsageJson: '{}',
      costUsd: 0,
      createdAt: '2026-12-10T10:00:00Z',
    });

    const beforeHuman = await handleTrackBCohort(
      new Request(
        `http://127.0.0.1/api/hitl/track-b?protocolVersionId=${seed.value.id}&stage=2`,
      ),
      proj.value.id,
    );
    expect(beforeHuman.status).toBe(200);
    const beforeBody = (await beforeHuman.json()) as { decisions: unknown[] };
    expect(beforeBody.decisions).toHaveLength(0);

    const adjRes = await handleTrackBAction(
      new Request('http://127.0.0.1/api/hitl/track-b', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'adjudicate',
          protocolVersionId: seed.value.id,
          stage: 2,
          paperId: rec.value.recordId,
          reviewerId: 'lead',
          decision: 'INCLUDE',
          rationale: 'Confirmed',
        }),
      }),
      proj.value.id,
    );
    expect(adjRes.status).toBe(201);

    const snapRes = await handleExportViewerSnapshotV2(
      new Request(
        `http://127.0.0.1/api/viewer-snapshot-v2?protocolVersionId=${seed.value.id}&stage=2`,
      ),
      proj.value.id,
    );
    expect(snapRes.status).toBe(200);
    const snapBody = (await snapRes.json()) as { format: string; schemaVersion: string };
    expect(snapBody.format).toBe('slr-viewer');
    expect(snapBody.schemaVersion).toBe('2.0.0');

    const archRes = await handleExportArchiveV2(proj.value.id);
    expect(archRes.status).toBe(200);
    const archBody = (await archRes.json()) as unknown;

    const impRes = await handleImportArchiveV2(
      new Request('http://127.0.0.1/api/archive-v2', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(archBody),
      }),
      proj.value.id,
    );
    expect(impRes.status).toBe(201);
    const impBody = (await impRes.json()) as { importedRecords: number; importedProtocols: number };
    expect(impBody.importedRecords).toBe(1);
    expect(impBody.importedProtocols).toBe(1);
  });
});
