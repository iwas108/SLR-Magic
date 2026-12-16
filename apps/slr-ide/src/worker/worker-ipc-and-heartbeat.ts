import {
  lockVault,
  resetVault,
  saveVaultSecret,
  setVaultPassword,
  unlockVault,
} from '@/application/use-cases/vault-use-cases';
import { isSupportedSecretKey } from '@/domain/vault/vault-policy';
import type { WorkerHeartbeat } from '@/domain/worker/heartbeat';
import type { AppContainer } from '@/infra/container';

export function applyWorkerIpcMessage(
  container: AppContainer,
  data: { readonly type?: string; readonly secrets?: Record<string, string> } | null,
  pid?: number,
  startedAt?: string
): void {
  if (!data) return;
  if (data.type === 'VAULT_SECRETS' && data.secrets) {
    container.vaultSession.setUnlocked('ipc', data.secrets);
    if (pid !== undefined && startedAt !== undefined) {
      writeWorkerHeartbeat(container, { pid, startedAt });
    }
  } else if (data.type === 'VAULT_LOCKED') {
    container.vaultSession.clear();
    if (pid !== undefined && startedAt !== undefined) {
      writeWorkerHeartbeat(container, { pid, startedAt });
    }
  }
}

export function writeWorkerHeartbeat(
  container: AppContainer,
  params: {
    readonly pid: number;
    readonly startedAt: string;
    readonly status?: 'IDLE' | 'BUSY';
    readonly activeRunId?: string | null;
    readonly activeJobId?: string | null;
    readonly geminiKeyAvailable?: boolean;
    readonly inFlightCalls?: number;
    readonly queuedRequests?: number;
  }
): WorkerHeartbeat {
  const nowIso = container.clock.nowIso();
  const isUnlocked = container.vaultSession.isUnlocked();
  const unlockedSecrets = isUnlocked
    ? container.vaultSession.getUnlockedSecrets()
    : null;
  const geminiKeyAvailable =
    params.geminiKeyAvailable !== undefined
      ? params.geminiKeyAvailable
      : Boolean(unlockedSecrets?.GEMINI_API_KEY?.trim());
  const openAiKeyAvailable = Boolean(unlockedSecrets?.OPENAI_API_KEY?.trim());
  const anthropicKeyAvailable = Boolean(unlockedSecrets?.ANTHROPIC_API_KEY?.trim());
  const openRouterKeyAvailable = Boolean(unlockedSecrets?.OPENROUTER_API_KEY?.trim());
  const customOpenAiKeyAvailable = Boolean(
    unlockedSecrets?.CUSTOM_OPENAI_API_KEY?.trim()
  );
  const openCitationsTokenAvailable = Boolean(
    unlockedSecrets?.OPENCITATIONS_TOKEN?.trim()
  );
  const semanticScholarKeyAvailable = Boolean(
    unlockedSecrets?.SEMANTIC_SCHOLAR_API_KEY?.trim()
  );
  const payload: WorkerHeartbeat = {
    pid: params.pid,
    status: params.status ?? 'IDLE',
    startedAt: params.startedAt,
    lastBeatAt: nowIso,
    activeRunId: params.activeRunId ?? null,
    activeJobId: params.activeJobId ?? null,
    vaultUnlocked: isUnlocked,
    geminiKeyAvailable,
    openAiKeyAvailable,
    anthropicKeyAvailable,
    openRouterKeyAvailable,
    customOpenAiKeyAvailable,
    openCitationsTokenAvailable,
    semanticScholarKeyAvailable,
    inFlightCalls: params.inFlightCalls ?? 0,
    queuedRequests: params.queuedRequests ?? 0,
  };
  container.appSettings.set('worker.heartbeat', payload, nowIso);
  return payload;
}

export function handleWorkerIpc(
  container: AppContainer,
  msg: unknown,
  pid: number,
  startedAt: string
): void {
  const data = msg as Record<string, unknown>;
  if (!data || typeof data.type !== 'string') return;

  if (data.type === 'UNLOCK_VAULT' && typeof data.password === 'string') {
    const res = unlockVault(container, { password: data.password });
    writeWorkerHeartbeat(container, { pid, startedAt });
    process.send?.({
      id: data.id,
      type: 'UNLOCK_VAULT_RESULT',
      ok: res.ok,
      error: res.ok ? undefined : res.error,
    });
  } else if (
    data.type === 'SAVE_SECRET' &&
    typeof data.key === 'string' &&
    typeof data.value === 'string'
  ) {
    if (!isSupportedSecretKey(data.key)) {
      process.send?.({
        id: data.id,
        type: 'SAVE_SECRET_RESULT',
        ok: false,
        error: `Unsupported vault secret key: ${data.key}`,
      });
      return;
    }
    const res = saveVaultSecret(container, {
      key: data.key,
      value: data.value,
      password: typeof data.password === 'string' ? data.password : undefined,
    });
    writeWorkerHeartbeat(container, { pid, startedAt });
    process.send?.({
      id: data.id,
      type: 'SAVE_SECRET_RESULT',
      ok: res.ok,
      error: res.ok ? undefined : res.error,
    });
  } else if (data.type === 'SET_PASSWORD' && typeof data.newPassword === 'string') {
    const res = setVaultPassword(container, {
      currentPassword:
        typeof data.currentPassword === 'string' ? data.currentPassword : undefined,
      newPassword: data.newPassword,
    });
    writeWorkerHeartbeat(container, { pid, startedAt });
    process.send?.({
      id: data.id,
      type: 'SET_PASSWORD_RESULT',
      ok: res.ok,
      error: res.ok ? undefined : res.error,
    });
  } else if (data.type === 'LOCK_VAULT') {
    lockVault(container);
    writeWorkerHeartbeat(container, {
      pid,
      startedAt,
      geminiKeyAvailable: false,
    });
    process.send?.({ id: data.id, type: 'LOCK_VAULT_RESULT', ok: true });
  } else if (
    data.type === 'RESET_VAULT' &&
    typeof data.confirmation === 'string'
  ) {
    const res = resetVault(container, { confirmation: data.confirmation });
    writeWorkerHeartbeat(container, {
      pid,
      startedAt,
      geminiKeyAvailable: false,
    });
    process.send?.({
      id: data.id,
      type: 'RESET_VAULT_RESULT',
      ok: res.ok,
      error: res.ok ? undefined : res.error,
    });
  } else {
    applyWorkerIpcMessage(
      container,
      data as {
        readonly type?: string;
        readonly secrets?: Record<string, string>;
      },
      pid,
      startedAt
    );
  }
}
