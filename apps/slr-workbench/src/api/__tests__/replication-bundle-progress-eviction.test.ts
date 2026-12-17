import { afterEach, describe, expect, it } from 'vitest';
import {
  applyBundleProgressEvent,
  clearBundleProgressStoreForTests,
  getBundleProgress,
  initBundleProgress,
} from '../replication-bundle-progress';

describe('Replication bundle progress eviction', () => {
  afterEach(() => {
    clearBundleProgressStoreForTests();
  });

  it('does not evict active bundle jobs at 10 minutes but evicts terminal jobs and enforces 60m cap', () => {
    const t0 = 1_000_000;
    initBundleProgress({ jobId: 'active_job_1', projectId: 'p1', kind: 'zip', nowMs: t0 });
    initBundleProgress({ jobId: 'done_job_1', projectId: 'p1', kind: 'zip', nowMs: t0 });
    applyBundleProgressEvent(
      'done_job_1',
      {
        phase: 'DONE',
        stepIndex: 9,
        totalSteps: 9,
        percent: 100,
        stepLabel: 'Done',
        currentFile: null,
        detail: null,
        filesCompleted: 10,
        bytesCompressed: 1000,
        error: null,
      },
      t0
    );

    const t15m = t0 + 15 * 60 * 1000;
    expect(getBundleProgress('p1', 'active_job_1', t15m)).not.toBeNull();
    expect(getBundleProgress('p1', 'done_job_1', t15m)).toBeNull();

    const t61m = t0 + 61 * 60 * 1000;
    expect(getBundleProgress('p1', 'active_job_1', t61m)).toBeNull();
  });
});
