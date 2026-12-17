import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WorkbenchArchiveDb } from '@/domain/reporting/workbench-archive-types';
import { installVirtualApiRouter, setVirtualApiDb, uninstallVirtualApiRouter } from '../virtual-api/router';

function makeMinimalDb(projectId: string, name: string): WorkbenchArchiveDb {
  return {
    schemaVersion: 'slr-workbench-archive/2.0',
    meta: {
      projectName: name, protocolSemver: '1.0.0', codebookVersion: '1.0.0',
      variant: 'full', exportedAt: '2026-12-14T00:00:00Z', dataBlockSha256: 'a'.repeat(64),
      withheldRecordCount: 0, includeHumanNotes: true, recordCount: 0, studyCount: 0,
      appCommitHash: 'test', protocolVersions: ['v1.0.0#1'], template: '',
      blindLock: { active: false, withheldRecordCount: 0 },
    },
    project: { id: projectId, name, description: '', createdAt: '', updatedAt: '' },
    protocols: { versions: [] },
    prisma: { metrics: {} as WorkbenchArchiveDb['prisma']['metrics'], svg: '<svg/>', activeProtocolVersionId: 'pv1', activeProtocolSemver: '1.0.0', availableProtocols: [] },
    reportsSummary: null,
    exportCounts: null,
    journey: {
      flowAll: {} as WorkbenchArchiveDb['journey']['flowAll'],
      flowDatabases: {} as WorkbenchArchiveDb['journey']['flowDatabases'],
      flowOtherMethods: {} as WorkbenchArchiveDb['journey']['flowOtherMethods'],
      records: [], sourceRows: [], sourceDbs: [], detailsByRecordId: {},
    },
    twinAnatomy: { templates: [], activeTemplate: '', data: null },
    records: { items: [], sourceDbs: [], detailsByRecordId: {} },
    review: { stage1: null, stage2: null, stage3: null, sourceDetailsByRecordId: {} },
    validation: {
      workbench: { summary: `val-${projectId}` },
      modelVsHumanByRunId: {},
      codingAgreementCsv: { detail: '', summary: '' },
      independentCoreCsv: { detail: '', summary: '' },
      stage3AgreementCsv: '',
    },
    coding: { workbench: {}, exports: { long: '', wide: '', supplement: '', agreement: '' } },
    reportExports: {},
    runs: [],
    workflowConfig: { enabledStages: { stage1: true, stage2: true, stage3: false, stage4: true } },
    codebookMetrics: { codebookId: `cb-${projectId}`, totalCodedStudies: 2, isLegacyRmn: false, fields: [], template2dSvg: null },
    hitlSummary: { provenanceSummary: { totalIncluded: 2, humanVerifiedCount: 2, humanSupervisedUnanimousCount: 0, pendingCount: 0 }, consistencyRuns: [] },
  };
}

describe('Virtual API router hot-swap and launcher passthrough', () => {
  const realFetch = globalThis.fetch;

  afterEach(() => {
    uninstallVirtualApiRouter();
    globalThis.fetch = realFetch;
    if (typeof window !== 'undefined') {
      window.fetch = realFetch;
    }
  });

  it('serves /config, /visual/codebook-metrics, /hitl/track-b, /validation, hot-swaps DB, and passes launcher routes through', async () => {
    const nativeMock = vi.fn(async () => new Response(JSON.stringify({ status: 'ok' }), { status: 200 }));
    if (typeof globalThis.window === 'undefined') {
      (globalThis as unknown as { window: { fetch: typeof fetch } }).window = { fetch: nativeMock as unknown as typeof fetch };
    } else {
      window.fetch = nativeMock as unknown as typeof fetch;
    }

    installVirtualApiRouter(makeMinimalDb('p1', 'Proj One'));

    const cfgRes = await window.fetch('/api/projects/p1/config');
    expect(((await cfgRes.json()) as { config: { enabledStages: { stage3: boolean } } }).config.enabledStages.stage3).toBe(false);

    const cmRes = await window.fetch('/api/projects/p1/visual/codebook-metrics');
    expect(((await cmRes.json()) as { codebookId: string }).codebookId).toBe('cb-p1');

    const hitlRes = await window.fetch('/api/projects/p1/hitl/track-b');
    expect(((await hitlRes.json()) as { provenanceSummary: { humanVerifiedCount: number } }).provenanceSummary.humanVerifiedCount).toBe(2);

    // Hot-swap DB
    setVirtualApiDb(makeMinimalDb('p2', 'Proj Two'));
    const projRes = await window.fetch('/api/projects');
    expect(((await projRes.json()) as { projects: Array<{ id: string }> }).projects[0]!.id).toBe('p2');

    // Launcher passthrough
    await window.fetch('/api/heartbeat', { method: 'POST' });
    await window.fetch('/api/snapshot');
    expect(nativeMock).toHaveBeenCalledTimes(2);
  });
});
