export interface WorkerHeartbeat {
  readonly pid: number;
  readonly status: 'IDLE' | 'BUSY';
  readonly startedAt: string;
  readonly lastBeatAt: string;
  readonly activeRunId: string | null;
  readonly activeJobId: string | null;
  readonly vaultUnlocked?: boolean;
  readonly geminiKeyAvailable?: boolean;
  readonly openAiKeyAvailable?: boolean;
  readonly anthropicKeyAvailable?: boolean;
  readonly openRouterKeyAvailable?: boolean;
  readonly customOpenAiKeyAvailable?: boolean;
  readonly openCitationsTokenAvailable?: boolean;
  readonly semanticScholarKeyAvailable?: boolean;
  readonly inFlightCalls?: number;
  readonly queuedRequests?: number;
}

export interface WorkerLivenessStatus {
  readonly online: boolean;
  readonly state: 'ONLINE' | 'STALE' | 'OFFLINE';
  readonly ageMs: number | null;
  readonly pid: number | null;
  readonly startedAt?: string | null;
  readonly vaultUnlocked?: boolean;
  readonly geminiKeyAvailable: boolean;
  readonly openAiKeyAvailable?: boolean;
  readonly anthropicKeyAvailable?: boolean;
  readonly openRouterKeyAvailable?: boolean;
  readonly customOpenAiKeyAvailable?: boolean;
  readonly openCitationsTokenAvailable?: boolean;
  readonly semanticScholarKeyAvailable?: boolean;
  readonly inFlightCalls?: number;
  readonly queuedRequests?: number;
}

export const DEFAULT_HEARTBEAT_TTL_MS = 15000;

export function evaluateWorkerLiveness(
  heartbeat: WorkerHeartbeat | null,
  nowMs: number,
  maxAgeMs: number = DEFAULT_HEARTBEAT_TTL_MS
): WorkerLivenessStatus {
  if (!heartbeat) {
    return {
      online: false, state: 'OFFLINE', ageMs: null, pid: null, startedAt: null,
      vaultUnlocked: false, geminiKeyAvailable: false, openAiKeyAvailable: false,
      anthropicKeyAvailable: false, openRouterKeyAvailable: false, customOpenAiKeyAvailable: false,
      inFlightCalls: 0, queuedRequests: 0,
    };
  }
  const beatMs = Date.parse(heartbeat.lastBeatAt);
  if (Number.isNaN(beatMs)) {
    return {
      online: false, state: 'OFFLINE', ageMs: null, pid: null, startedAt: null,
      vaultUnlocked: false, geminiKeyAvailable: false, openAiKeyAvailable: false,
      anthropicKeyAvailable: false, openRouterKeyAvailable: false, customOpenAiKeyAvailable: false,
      inFlightCalls: 0, queuedRequests: 0,
    };
  }
  const ageMs = Math.max(0, nowMs - beatMs);
  const geminiKeyAvailable = Boolean(heartbeat.geminiKeyAvailable);
  const openAiKeyAvailable = Boolean(heartbeat.openAiKeyAvailable);
  const anthropicKeyAvailable = Boolean(heartbeat.anthropicKeyAvailable);
  const openRouterKeyAvailable = Boolean(heartbeat.openRouterKeyAvailable);
  const customOpenAiKeyAvailable = Boolean(heartbeat.customOpenAiKeyAvailable);
  const vaultUnlocked = Boolean(heartbeat.vaultUnlocked ?? geminiKeyAvailable);
  const openCitationsTokenAvailable = Boolean(heartbeat.openCitationsTokenAvailable);
  const semanticScholarKeyAvailable = Boolean(heartbeat.semanticScholarKeyAvailable);
  const inFlightCalls = heartbeat.inFlightCalls ?? 0; // invariant-ok: worker heartbeat metric defaults to 0
  const queuedRequests = heartbeat.queuedRequests ?? 0; // invariant-ok: worker heartbeat metric defaults to 0
  if (ageMs <= maxAgeMs) {
    return {
      online: true,
      state: 'ONLINE',
      ageMs,
      pid: heartbeat.pid,
      startedAt: heartbeat.startedAt ?? null,
      vaultUnlocked,
      geminiKeyAvailable,
      openAiKeyAvailable,
      anthropicKeyAvailable,
      openRouterKeyAvailable,
      customOpenAiKeyAvailable,
      openCitationsTokenAvailable,
      semanticScholarKeyAvailable,
      inFlightCalls,
      queuedRequests,
    };
  }
  return {
    online: false,
    state: 'STALE',
    ageMs,
    pid: heartbeat.pid,
    startedAt: heartbeat.startedAt ?? null,
    vaultUnlocked: false,
    geminiKeyAvailable: false,
    openAiKeyAvailable: false,
    anthropicKeyAvailable: false,
    openRouterKeyAvailable: false,
    customOpenAiKeyAvailable: false,
    openCitationsTokenAvailable: false,
    semanticScholarKeyAvailable: false,
    inFlightCalls,
    queuedRequests,
  };
}

export function evaluateOtherWorkerHeartbeat(
  heartbeat: WorkerHeartbeat | null | undefined,
  nowMs: number,
  currentPid?: number | null,
  maxAgeMs = 10000
): { readonly running: boolean; readonly pid?: number; readonly error?: string } {
  if (!heartbeat || !heartbeat.pid || !heartbeat.lastBeatAt) {
    return { running: false };
  }
  const beatMs = Date.parse(heartbeat.lastBeatAt);
  if (Number.isNaN(beatMs)) {
    return { running: false };
  }
  const ageMs = Math.max(0, nowMs - beatMs);
  if (
    ageMs < maxAgeMs &&
    (currentPid === undefined || currentPid === null || heartbeat.pid !== currentPid)
  ) {
    return {
      running: true,
      pid: heartbeat.pid,
      error: `Worker already running (pid ${heartbeat.pid})`,
    };
  }
  return { running: false };
}

