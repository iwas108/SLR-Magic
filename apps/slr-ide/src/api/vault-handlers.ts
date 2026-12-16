import { z } from 'zod';
import { getDefaultContainer } from '@/infra/container';
import { workerProcessManager } from '@/infra/worker/worker-process-manager';
import { getSystemStatus } from '@/application/use-cases/system-use-cases';
import {
  lockVault,
  resetVault,
  saveVaultSecret,
  setVaultPassword,
  unlockVault,
} from '@/application/use-cases/vault-use-cases';
import { VAULT_SECRET_KEYS } from '@/domain/vault/vault-policy';

const VaultActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('SET_PASSWORD'),
    currentPassword: z.string().optional(),
    newPassword: z.string(),
  }),
  z.object({
    action: z.literal('UNLOCK'),
    password: z.string(),
  }),
  z.object({
    action: z.literal('LOCK'),
  }),
  z.object({
    action: z.literal('RESET'),
    confirmation: z.string(),
  }),
  z.object({
    action: z.literal('SAVE_SECRET'),
    key: z.enum(VAULT_SECRET_KEYS),
    value: z.string(),
    password: z.string().optional(),
  }),
]);

export async function handleGetVaultStatus(): Promise<Response> {
  const container = await getDefaultContainer();
  return Response.json({ vault: getSystemStatus(container).vault });
}

export async function handleVaultAction(request: Request): Promise<Response> {
  const raw: unknown = await request.json().catch(() => null);
  const parsed = VaultActionSchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json(
      { error: 'Invalid vault request payload.' },
      { status: 400 }
    );
  }

  const container = await getDefaultContainer();
  const payload = parsed.data;

  if (payload.action === 'UNLOCK') {
    const res = unlockVault(container, { password: payload.password });
    if (!res.ok) {
      return Response.json({ error: res.error }, { status: 400 });
    }
    if (workerProcessManager.isWorkerRunning()) {
      await workerProcessManager.unlockVault(payload.password);
    }
    return Response.json({ vault: getSystemStatus(container).vault });
  }

  if (payload.action === 'SAVE_SECRET') {
    const res = saveVaultSecret(container, {
      key: payload.key,
      value: payload.value,
      password: payload.password,
    });
    if (!res.ok) {
      return Response.json({ error: res.error }, { status: 400 });
    }
    if (workerProcessManager.isWorkerRunning()) {
      await workerProcessManager.saveSecret(
        payload.key,
        payload.value,
        payload.password
      );
    }
    return Response.json({ vault: getSystemStatus(container).vault });
  }

  if (payload.action === 'SET_PASSWORD') {
    const res = setVaultPassword(container, {
      currentPassword: payload.currentPassword,
      newPassword: payload.newPassword,
    });
    if (!res.ok) {
      return Response.json({ error: res.error }, { status: 400 });
    }
    if (workerProcessManager.isWorkerRunning()) {
      await workerProcessManager.setPassword(
        payload.newPassword,
        payload.currentPassword
      );
    }
    return Response.json({ vault: getSystemStatus(container).vault });
  }

  if (payload.action === 'LOCK') {
    if (workerProcessManager.isWorkerRunning()) {
      await workerProcessManager.lockVault();
    }
    lockVault(container);
    return handleGetVaultStatus();
  }

  if (payload.action === 'RESET') {
    if (workerProcessManager.isWorkerRunning()) {
      await workerProcessManager.resetVault(payload.confirmation);
    }
    const res = resetVault(container, { confirmation: payload.confirmation });
    if (!res.ok) {
      return Response.json({ error: res.error }, { status: 400 });
    }
    return handleGetVaultStatus();
  }

  return Response.json({ error: 'Unknown action' }, { status: 400 });
}
