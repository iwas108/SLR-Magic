import { describe, expect, it } from 'vitest';
import {
  evaluateOtherWorkerHeartbeat,
  evaluateWorkerLiveness,
  type WorkerHeartbeat,
} from '../worker/heartbeat';

describe('evaluateOtherWorkerHeartbeat', () => {
  const baseHeartbeat: WorkerHeartbeat = {
    pid: 1001,
    status: 'IDLE',
    startedAt: '2026-10-23T10:00:00.000Z',
    lastBeatAt: '2026-10-23T10:00:08.000Z',
    activeRunId: null,
    activeJobId: null,
    geminiKeyAvailable: true,
  };

  it('returns running false if heartbeat is null, undefined, or missing pid or lastBeatAt', () => {
    const nowMs = Date.parse('2026-10-23T10:00:10.000Z');
    expect(evaluateOtherWorkerHeartbeat(null, nowMs)).toEqual({ running: false });
    expect(evaluateOtherWorkerHeartbeat(undefined, nowMs)).toEqual({ running: false });
    expect(
      evaluateOtherWorkerHeartbeat({ ...baseHeartbeat, pid: 0 as unknown as number }, nowMs)
    ).toEqual({ running: false });
    expect(
      evaluateOtherWorkerHeartbeat({ ...baseHeartbeat, lastBeatAt: '' }, nowMs)
    ).toEqual({ running: false });
    expect(
      evaluateOtherWorkerHeartbeat({ ...baseHeartbeat, lastBeatAt: 'invalid-date' }, nowMs)
    ).toEqual({ running: false });
  });

  it('detects running worker from another pid when age is under 10 seconds', () => {
    const nowMs = Date.parse('2026-10-23T10:00:10.000Z'); // 2000ms age
    // currentPid undefined
    expect(evaluateOtherWorkerHeartbeat(baseHeartbeat, nowMs)).toEqual({
      running: true,
      pid: 1001,
      error: 'Worker already running (pid 1001)',
    });
    // currentPid null
    expect(evaluateOtherWorkerHeartbeat(baseHeartbeat, nowMs, null)).toEqual({
      running: true,
      pid: 1001,
      error: 'Worker already running (pid 1001)',
    });
    // different pid
    expect(evaluateOtherWorkerHeartbeat(baseHeartbeat, nowMs, 2002)).toEqual({
      running: true,
      pid: 1001,
      error: 'Worker already running (pid 1001)',
    });
  });

  it('allows start if currentPid matches heartbeat pid', () => {
    const nowMs = Date.parse('2026-10-23T10:00:10.000Z'); // 2000ms age
    expect(evaluateOtherWorkerHeartbeat(baseHeartbeat, nowMs, 1001)).toEqual({
      running: false,
    });
  });

  it('allows start if heartbeat age is >= 10 seconds', () => {
    const nowMs = Date.parse('2026-10-23T10:00:20.000Z'); // 12000ms age
    expect(evaluateOtherWorkerHeartbeat(baseHeartbeat, nowMs, 2002)).toEqual({
      running: false,
    });
  });

  it('evaluates liveness with missing startedAt in ONLINE and STALE states', () => {
    const nowMs = Date.parse('2026-10-23T10:00:10.000Z');
    const onlineNoStart = evaluateWorkerLiveness(
      {
        pid: 1001,
        status: 'IDLE',
        lastBeatAt: '2026-10-23T10:00:08.000Z',
        activeRunId: null,
        activeJobId: null,
      } as unknown as WorkerHeartbeat,
      nowMs
    );
    expect(onlineNoStart.startedAt).toBeNull();
    expect(onlineNoStart.online).toBe(true);

    const staleNoStart = evaluateWorkerLiveness(
      {
        pid: 1001,
        status: 'IDLE',
        lastBeatAt: '2026-10-23T09:00:00.000Z',
        activeRunId: null,
        activeJobId: null,
      } as unknown as WorkerHeartbeat,
      nowMs
    );
    expect(staleNoStart.startedAt).toBeNull();
    expect(staleNoStart.online).toBe(false);
  });
});
