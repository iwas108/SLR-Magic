import {
  evaluateWorkerLiveness,
  type WorkerHeartbeat,
  type WorkerLivenessStatus,
} from '@/domain/worker/heartbeat';
import {
  DEFAULT_AUTOMATIC_BACKUP_POLICY,
  resolveAutomaticBackupPolicy,
  type AutomaticBackupPolicy,
  type BackupRecord,
} from '@/domain/backup/backup-policy';
import type {
  AppSettingsRepositoryPort,
  BackupRepositoryPort,
  ClockPort,
} from '../ports';
import {
  getVaultStatus,
  type VaultStatusDto,
  type VaultUseCaseDeps,
} from './vault-use-cases';

export interface SystemSettingsDto {
  readonly theme: 'light' | 'dark';
  readonly unpaywallEnabled: boolean;
  readonly unpaywallEmail: string;
  readonly pdfishEnabled: boolean;
  readonly pdfishBaseUrl: string;
  readonly automaticBackups: AutomaticBackupPolicy;
  readonly maxPdfSizeMb: number;
}

export interface E2eProviderOptionDto {
  readonly id: 'GEMINI' | string;
  readonly label: string;
  readonly defaultModelsByStage: Record<'STAGE_1' | 'STAGE_2' | 'STAGE_3' | 'STAGE_4', string>;
}

export interface SystemStatusDto {
  readonly worker: WorkerLivenessStatus;
  readonly latestBackup: BackupRecord | null;
  readonly backupCount: number;
  readonly vault: VaultStatusDto;
  readonly settings: SystemSettingsDto;
  readonly pendingMigrationsCount?: number;
  readonly e2eMode?: boolean;
  readonly e2eProviders?: ReadonlyArray<E2eProviderOptionDto>;
}

export interface SystemUseCaseDeps extends VaultUseCaseDeps {
  readonly clock: ClockPort;
  readonly appSettings: AppSettingsRepositoryPort;
  readonly backups: BackupRepositoryPort;
  readonly e2eMode?: boolean;
  readonly e2eProviders?: ReadonlyArray<E2eProviderOptionDto>;
}

const DEFAULT_SETTINGS: SystemSettingsDto = {
  theme: 'light',
  unpaywallEnabled: false,
  unpaywallEmail: '',
  pdfishEnabled: false,
  pdfishBaseUrl: 'http://localhost:5000',
  automaticBackups: DEFAULT_AUTOMATIC_BACKUP_POLICY,
  maxPdfSizeMb: 50,
};

function clampPdfSizeMb(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return DEFAULT_SETTINGS.maxPdfSizeMb;
  return Math.max(5, Math.min(500, Math.round(n)));
}

const UNPAYWALL_CONFIG_KEY = 'unpaywall_config';
const PDFISH_CONFIG_KEY = 'pdfish_config';

export function getSystemStatus(deps: SystemUseCaseDeps): SystemStatusDto {
  const heartbeat = deps.appSettings.get<WorkerHeartbeat>('worker.heartbeat');
  const worker = evaluateWorkerLiveness(heartbeat, deps.clock.nowMs());
  const allBackups = deps.backups.listAll();
  const latestBackup = allBackups[0] ?? null;
  const savedSettings =
    deps.appSettings.get<Partial<SystemSettingsDto>>('ui.settings') ?? {};
  const unpaywallConfig =
    deps.appSettings.get<{ enabled?: boolean; contactEmail?: string }>(UNPAYWALL_CONFIG_KEY);
  const pdfishConfig =
    deps.appSettings.get<{ enabled?: boolean; baseUrl?: string }>(PDFISH_CONFIG_KEY);

  const unpaywallEnabled =
    typeof unpaywallConfig?.enabled === 'boolean'
      ? unpaywallConfig.enabled
      : Boolean(savedSettings.unpaywallEnabled);

  const unpaywallEmail =
    typeof unpaywallConfig?.contactEmail === 'string'
      ? unpaywallConfig.contactEmail
      : (savedSettings.unpaywallEmail ?? '');

  const pdfishEnabled =
    typeof pdfishConfig?.enabled === 'boolean'
      ? pdfishConfig.enabled
      : (savedSettings.pdfishEnabled !== undefined ? Boolean(savedSettings.pdfishEnabled) : DEFAULT_SETTINGS.pdfishEnabled);

  const pdfishBaseUrl =
    typeof pdfishConfig?.baseUrl === 'string' && pdfishConfig.baseUrl.trim()
      ? pdfishConfig.baseUrl.trim()
      : (savedSettings.pdfishBaseUrl ?? DEFAULT_SETTINGS.pdfishBaseUrl);

  const rawVault = getVaultStatus(deps);
  const workerVaultUnlocked = Boolean(
    worker.online && (worker.vaultUnlocked || worker.geminiKeyAvailable)
  );
  const vaultUnlocked =
    rawVault.initialized && (rawVault.unlocked || workerVaultUnlocked);
  const mergeKey = (
    local: { readonly configured: boolean; readonly maskedPreview: string } | undefined,
    workerAvail?: boolean
  ) => ({
    configured: Boolean(local?.configured) || Boolean(worker.online && workerAvail),
    maskedPreview: local?.maskedPreview || (worker.online && workerAvail ? '••••••••' : ''),
  });
  const vault: VaultStatusDto = {
    ...rawVault,
    unlocked: vaultUnlocked,
    webUnlocked: rawVault.unlocked,
    workerUnlocked: workerVaultUnlocked,
    secrets: {
      ...rawVault.secrets,
      GEMINI_API_KEY: mergeKey(rawVault.secrets.GEMINI_API_KEY, worker.geminiKeyAvailable),
      OPENAI_API_KEY: mergeKey(rawVault.secrets.OPENAI_API_KEY, worker.openAiKeyAvailable),
      ANTHROPIC_API_KEY: mergeKey(rawVault.secrets.ANTHROPIC_API_KEY, worker.anthropicKeyAvailable),
      OPENROUTER_API_KEY: mergeKey(rawVault.secrets.OPENROUTER_API_KEY, worker.openRouterKeyAvailable),
      CUSTOM_OPENAI_API_KEY: mergeKey(rawVault.secrets.CUSTOM_OPENAI_API_KEY, worker.customOpenAiKeyAvailable),
      OPENCITATIONS_TOKEN: mergeKey(rawVault.secrets.OPENCITATIONS_TOKEN, worker.openCitationsTokenAvailable),
      SEMANTIC_SCHOLAR_API_KEY: mergeKey(rawVault.secrets.SEMANTIC_SCHOLAR_API_KEY, worker.semanticScholarKeyAvailable),
    },
  };

  return {
    worker,
    latestBackup,
    backupCount: allBackups.length,
    vault,
    pendingMigrationsCount:
      deps.appSettings.get<number>('system.deferredPendingMigrationsCount') ?? 0, // invariant-ok: default to 0 deferred pending migrations when unset
    e2eMode: Boolean(deps.e2eMode),
    ...(deps.e2eMode && deps.e2eProviders ? { e2eProviders: deps.e2eProviders } : {}),
    settings: {
      theme: savedSettings.theme === 'dark' ? 'dark' : DEFAULT_SETTINGS.theme,
      unpaywallEnabled,
      unpaywallEmail,
      pdfishEnabled,
      pdfishBaseUrl,
      automaticBackups: resolveAutomaticBackupPolicy(
        savedSettings.automaticBackups
      ),
      maxPdfSizeMb: clampPdfSizeMb(savedSettings.maxPdfSizeMb),
    },
  };
}

export function updateSystemSettings(
  deps: SystemUseCaseDeps,
  patch: Partial<SystemSettingsDto>
): SystemSettingsDto {
  const current = getSystemStatus(deps).settings;
  const updated: SystemSettingsDto = {
    theme: patch.theme ?? current.theme,
    unpaywallEnabled: patch.unpaywallEnabled ?? current.unpaywallEnabled,
    unpaywallEmail:
      patch.unpaywallEmail !== undefined
        ? patch.unpaywallEmail.trim()
        : current.unpaywallEmail,
    pdfishEnabled: patch.pdfishEnabled ?? current.pdfishEnabled,
    pdfishBaseUrl:
      patch.pdfishBaseUrl !== undefined
        ? patch.pdfishBaseUrl.trim()
        : current.pdfishBaseUrl,
    automaticBackups:
      patch.automaticBackups !== undefined
        ? resolveAutomaticBackupPolicy(patch.automaticBackups)
        : current.automaticBackups,
    maxPdfSizeMb:
      patch.maxPdfSizeMb !== undefined
        ? clampPdfSizeMb(patch.maxPdfSizeMb)
        : current.maxPdfSizeMb,
  };
  deps.appSettings.set('ui.settings', updated, deps.clock.nowIso());
  deps.appSettings.set(UNPAYWALL_CONFIG_KEY, {
    enabled: updated.unpaywallEnabled,
    contactEmail: updated.unpaywallEmail,
  }, deps.clock.nowIso());
  deps.appSettings.set(PDFISH_CONFIG_KEY, {
    enabled: updated.pdfishEnabled,
    baseUrl: updated.pdfishBaseUrl,
  }, deps.clock.nowIso());
  return updated;
}
