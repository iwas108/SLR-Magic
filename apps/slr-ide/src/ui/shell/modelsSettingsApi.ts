import type {
  ApiModelSnapshot,
  ConnectionTestRecord,
  ModelPrice,
  ModelSpec,
} from '@/domain/screening/types';
import { pollGeminiRequest } from '../screens/screening/poll-request';

export interface SystemModelsSnapshot {
  specs: ModelSpec[];
  prices: ModelPrice[];
  apiModels: ApiModelSnapshot[];
  recentTests: ConnectionTestRecord[];
  workerOnline: boolean;
}

export async function fetchSystemModelsSnapshot(): Promise<SystemModelsSnapshot> {
  const [modelsRes, testsRes, statusRes] = await Promise.all([
    fetch('/api/system/models'),
    fetch('/api/system/test-gemini'),
    fetch('/api/system/status'),
  ]);
  const snapshot: SystemModelsSnapshot = {
    specs: [],
    prices: [],
    apiModels: [],
    recentTests: [],
    workerOnline: false,
  };
  if (modelsRes.ok) {
    const data = (await modelsRes.json()) as {
      specs?: ModelSpec[];
      prices?: ModelPrice[];
      apiModels?: ApiModelSnapshot[];
    };
    snapshot.specs = data.specs ?? [];
    snapshot.prices = data.prices ?? [];
    snapshot.apiModels = data.apiModels ?? [];
  }
  if (testsRes.ok) {
    const testData = (await testsRes.json()) as { tests?: ConnectionTestRecord[] };
    snapshot.recentTests = testData.tests ?? [];
  }
  if (statusRes.ok) {
    const statusData = (await statusRes.json()) as { worker?: { online?: boolean } };
    snapshot.workerOnline = Boolean(statusData.worker?.online);
  }
  return snapshot;
}

export async function refreshGoogleModels(): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch('/api/system/models/refresh', { method: 'POST' });
  const data = (await res.json().catch(() => ({}))) as { requestId?: string; error?: string };
  if (res.ok && data.requestId) {
    const poll = await pollGeminiRequest(data.requestId, { maxWaitMs: 60000 });
    return poll.ok ? { ok: true } : { ok: false, error: poll.error ?? 'Unknown error' };
  }
  return { ok: false, error: data.error ?? 'Unknown error' };
}

export async function runGeminiConnectionTest(
  modelId: string,
  serviceTier: 'standard' | 'flex'
): Promise<{ ok: boolean; stage?: string | null; message: string }> {
  const res = await fetch('/api/system/test-gemini', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ modelId, serviceTier }),
  });
  const data = (await res.json()) as { requestId?: string; stage?: string; error?: string };
  if (res.ok && data.requestId) {
    const poll = await pollGeminiRequest<{
      durationMs?: number;
      serviceTier?: string;
      countedInputTokens?: number;
      inputTokens?: number;
      outputTokens?: number;
      thinkingTokens?: number;
      costUsd?: number;
      interactionId?: string;
    }>(data.requestId, { maxWaitMs: serviceTier === 'flex' ? 900000 : 30000 });
    if (poll.ok && poll.result) {
      const r = poll.result;
      return {
        ok: true,
        message: `Connected successfully in ${r.durationMs} ms (${r.serviceTier} tier). Input: ${r.countedInputTokens} counted vs ${r.inputTokens} actual. Output: ${r.outputTokens}, Think: ${r.thinkingTokens}. Cost: $${Number(r.costUsd).toFixed(6)} USD. [ID: ${r.interactionId ?? 'n/a'}]`,
      };
    }
    return {
      ok: false,
      stage: poll.errorCode ?? 'unknown',
      message: poll.error ?? 'Connection test failed.',
    };
  }
  return {
    ok: false,
    stage: data.stage ?? 'unknown',
    message: data.error ?? 'Connection test failed.',
  };
}
