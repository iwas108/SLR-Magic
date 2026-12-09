import db from '@/lib/db';
import { ChildProcess } from 'child_process';
import { streamManager } from './stream-manager';

export interface GlobalBatchState {
  isExecuting: boolean;
  steps: string[];
  currentStep: string | null;
  stepStartTime: number | null;
  progress: number;
  statusText: string;
  logs: string[];
  currentItem: string | null;
  indexingState: any | null;
  pipelineStats: {
    matched: number;
    downloaded: number;
    failed: number;
    current: number;
    total: number;
    savedSpaceBytes: number;
    originalSpaceBytes: number;
  };
  activeChild: ChildProcess | null;
  cancelRequested: boolean;
  listeners: Array<(msg: any) => void>;
  forceUpdate?: boolean;
}

export class BatchStateTracker {
  private static instance: BatchStateTracker;

  private constructor() {
    const globalState = (global as any);
    if (!globalState.batchState) {
      globalState.batchState = {
        isExecuting: false,
        steps: [],
        currentStep: null,
        stepStartTime: null,
        progress: 0,
        statusText: '',
        logs: [],
        currentItem: null,
        indexingState: null,
        pipelineStats: {
          matched: 0,
          downloaded: 0,
          failed: 0,
          current: 0,
          total: 0,
          savedSpaceBytes: 0,
          originalSpaceBytes: 0
        },
        activeChild: null,
        cancelRequested: false,
        listeners: []
      };
    }
  }

  public static getInstance(): BatchStateTracker {
    if (!BatchStateTracker.instance) {
      BatchStateTracker.instance = new BatchStateTracker();
    }
    return BatchStateTracker.instance;
  }

  public getState(): GlobalBatchState {
    const globalState = (global as any);
    return globalState.batchState as GlobalBatchState;
  }

  public resetBatchState(steps: string[], forceUpdate: boolean = false): void {
    const state = this.getState();
    state.isExecuting = true;
    state.steps = steps;
    state.forceUpdate = forceUpdate;
    state.currentStep = null;
    state.stepStartTime = null;
    state.progress = 0;
    state.statusText = 'Initializing pipeline...';
    state.logs = [];
    state.currentItem = null;
    state.indexingState = null;
    state.pipelineStats = {
      matched: 0,
      downloaded: 0,
      failed: 0,
      current: 0,
      total: 0,
      savedSpaceBytes: 0,
      originalSpaceBytes: 0
    };
    state.activeChild = null;
    state.cancelRequested = false;
  }

  public pushLog(msg: string): void {
    const state = this.getState();
    state.logs.push(msg);
    if (state.logs.length > 500) {
      state.logs.shift();
    }
  }

  public persistCheckpoint(checkpointData: any): void {
    try {
      db.prepare(`
        INSERT INTO configs (key, value) VALUES ('BATCH_CHECKPOINT', ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value
      `).run(JSON.stringify(checkpointData));
    } catch (e) {
      console.error('Failed to persist checkpoint in db:', e);
    }
  }

  public updateStateFromMsg(parsed: any): void {
    const state = this.getState();
    const globalState = (global as any);

    if (parsed.event === 'step_start') {
      state.currentStep = parsed.step;
      state.stepStartTime = Date.now();
      state.indexingState = null;
      state.pipelineStats = {
        matched: 0,
        downloaded: 0,
        failed: 0,
        current: 0,
        total: 0,
        savedSpaceBytes: 0,
        originalSpaceBytes: 0
      };
      state.statusText = parsed.message;
      this.pushLog(`>>> ${parsed.message}`);
    } else if (parsed.event === 'step_complete') {
      state.indexingState = null;
      this.pushLog(`<<< ${parsed.message}`);
    } else if (parsed.event === 'complete' && !parsed.step) {
      state.indexingState = null;
      state.progress = 100;
      state.statusText = parsed.message;
      this.pushLog(`[SUCCESS]: ${parsed.message}`);
    } else if (parsed.event === 'error') {
      state.indexingState = null;
      this.pushLog(`[ERROR]: ${parsed.message}`);
    } else if (parsed.event === 'log') {
      this.pushLog(parsed.message);
    } else if (parsed.info) {
      this.pushLog(`[INFO]: ${parsed.info}`);
    } else if (parsed.event === 'comparing') {
      state.currentItem = `${(state.currentItem || '').split(' | ')[0]} | Comparing: ${parsed.filename}`;
    } else if (parsed.event === 'indexing') {
      state.indexingState = {
        filename: parsed.filename,
        tool: parsed.tool,
        current: parsed.current,
        total: parsed.total
      };
      if (parsed.current === parsed.total) {
        if (globalState.indexingDismissTimeout) {
          clearTimeout(globalState.indexingDismissTimeout);
        }
        globalState.indexingDismissTimeout = setTimeout(() => {
          if (globalState.batchState) {
            globalState.batchState.indexingState = null;
            streamManager.broadcast({ event: 'clear_indexing' });
          }
        }, 10000);
      }
    } else if (parsed.step === 'scan') {
      if (parsed.event === 'progress') {
        const percent = Math.round((parsed.current / parsed.total) * 100);
        state.pipelineStats.current = parsed.current;
        state.pipelineStats.total = parsed.total;
        state.progress = percent;
        state.currentItem = `Paper: ${parsed.paper_id} - "${parsed.title}"`;
        state.statusText = `Matching Cache: paper ${parsed.current} of ${parsed.total}...`;
      } else if (parsed.event === 'match') {
        state.pipelineStats.matched += 1;
        this.pushLog(`✓ Matched: ${parsed.paper_id} - "${parsed.filename}" (${parsed.method})`);
        state.statusText = `Matched paper ${parsed.paper_id}...`;
      }
    } else if (parsed.step === 'map_publisher') {
      if (parsed.event === 'start') {
        state.pipelineStats.total = parsed.total;
        state.pipelineStats.current = 0;
        state.pipelineStats.failed = 0;
        this.pushLog(`Publisher mapping starting for ${parsed.total} papers...`);
        state.statusText = 'Launching Publisher Mapper...';
      } else if (parsed.event === 'progress') {
        const percent = Math.round((parsed.current / parsed.total) * 100);
        state.pipelineStats.current = parsed.current;
        state.progress = percent;
        state.currentItem = parsed.title;
        state.statusText = `Mapping Publisher: paper ${parsed.current} of ${parsed.total}...`;
        this.pushLog(`[Map ${parsed.current}/${parsed.total}] Processing publisher for: "${parsed.title}"`);
      } else if (parsed.event === 'paper_success') {
        this.pushLog(`✓ Mapped publisher for ${parsed.paper_id}.`);
      } else if (parsed.event === 'paper_fail') {
        state.pipelineStats.failed += 1;
        this.pushLog(`✗ Publisher mapping failed for ${parsed.paper_id}: ${parsed.error}`);
      }
    } else if (parsed.step === 'verify') {
      if (parsed.event === 'start') {
        state.pipelineStats.total = parsed.total;
        state.pipelineStats.current = 0;
        state.pipelineStats.failed = 0;
        this.pushLog(`PDF Integrity Verification starting for ${parsed.total} papers...`);
        state.statusText = 'Launching PDF Integrity Verifier...';
      } else if (parsed.event === 'progress') {
        const percent = Math.round((parsed.current / parsed.total) * 100);
        state.pipelineStats.current = parsed.current;
        state.progress = percent;
        state.currentItem = parsed.title;
        state.statusText = `Verifying PDF: paper ${parsed.current} of ${parsed.total}...`;
        this.pushLog(`[Verify ${parsed.current}/${parsed.total}] Auditing PDF for: "${parsed.title}"`);
      } else if (parsed.event === 'paper_success') {
        this.pushLog(`✓ Verification passed for ${parsed.paper_id}.`);
      } else if (parsed.event === 'paper_fail') {
        state.pipelineStats.failed += 1;
        this.pushLog(`✗ Verification failed for ${parsed.paper_id}: ${parsed.error}`);
      }
    } else if (parsed.step === 'sync') {
      if (parsed.event === 'start') {
        state.pipelineStats.total = parsed.total;
        state.pipelineStats.current = 0;
        state.pipelineStats.failed = 0;
      } else if (parsed.event === 'rclone_log') {
        this.pushLog(parsed.message);
        const match = parsed.message.match(/INFO\s*:\s*([^:]+\.pdf):\s*(.*)/i);
        if (match) {
          state.currentItem = `Syncing: ${match[1]} (${match[2]})`;
        }
      } else if (parsed.event === 'linking') {
        state.currentItem = `Linking paper: ${parsed.paper_id}`;
      } else if (parsed.event === 'link_success') {
        state.pipelineStats.current += 1;
        this.pushLog(`✓ Drive link generated for ${parsed.paper_id}: ${parsed.link}`);
      } else if (parsed.event === 'link_fail') {
        state.pipelineStats.failed += 1;
        this.pushLog(`✗ Drive link failed for ${parsed.paper_id}: ${parsed.message}`);
      }
    }
  }
}

export const batchStateTracker = BatchStateTracker.getInstance();
