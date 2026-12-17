import os from 'node:os';
import path from 'node:path';
import { logResolvedPdfRootOnce } from '@/application/use-cases/pdf-storage-config';
import { SqliteBackupEngine } from './backup/backup-engine';
import { SystemClock } from './clock/system-clock';
import { createDatabaseHandle, isTestEnvironment, type DatabaseHandle } from './db/connection';
import { createTextsDatabaseHandle, type TextsDatabaseHandle } from './db/texts-db';
import { runMigrationsWithAutoBackup } from './db/migrate';
import { LocalPdfTextExtractor } from './fulltext/pdf-text-extractor';
import { CompositeBatchLlmProvider, CompositeLlmProvider } from './llm/llm-provider';
import { DocsProtocolSeedLoader } from './protocol/docs-seed-loader';
import { SqliteAppSettingsRepository } from './repositories/app-settings-repository';
import { SqliteAuditEventRepository } from './repositories/audit-event-repository';
import { SqliteBackupRepository } from './repositories/backup-repository';
import { SqliteCodingRepository } from './repositories/coding-repository';
import { SqliteFulltextRepository } from './repositories/fulltext-repository';
import { SqliteFileDerivativesRepository } from './repositories/fulltext-derivatives-repository';
import { SqliteIdentificationRepository } from './repositories/identification-repository';
import { SqliteHitlDecisionRepository } from './repositories/hitl-decision-repository';
import { SqliteJourneyRepository } from './repositories/journey-repository';
import { SqliteLlmProposalRepository } from './repositories/llm-proposal-repository';
import { SqliteModelConsistencyRepository } from './repositories/model-consistency-repository';
import { SqliteProjectRepository } from './repositories/project-repository';
import { SqliteProtocolRepository } from './repositories/protocol-repository';
import { SqliteScreeningRepository } from './repositories/screening-repository';
import { SqliteSnowballRepository } from './repositories/snowball-repository';
import { SqliteReportingRepository } from './repositories/reporting-repository';
import { SqliteValidationRepository } from './repositories/validation-repository';
import { SqliteVaultRepository } from './repositories/vault-repository';
import { SqliteGeminiRequestsRepository } from './repositories/gemini-requests-repository';
import { SqliteQuoteVerificationRepository } from './repositories/quote-verification-repository';
import { SqliteTechnicalRemediationRepository } from './repositories/technical-remediation-repository';
import { resolveExternalClients } from './container-clients';
import { optimizeOversizedPdfFile } from './fulltext/pdf-lossless-and-image-optimizer';
import { renderPrismaSvgToPdf } from './reporting/prisma-svg-to-pdf';
import { AesGcmVaultCrypto } from './vault/vault-crypto';
import { InMemoryVaultSession } from './vault/vault-session';
import { WebAppLlmProvider } from './llm/web-app-llm-provider';
import { ModelProviderRouter } from './llm/model-provider-router';
import { getE2eProviders, isE2eMode } from './e2e-flag';
import { ExplorerBundleLoader } from './visual/explorer-bundle-loader';
import { FileTemplateLoader } from './visual/file-template-loader';
import type { AppContainer, CreateContainerOptions } from './container-types';
import { getBackupRoot } from './paths/workspace-paths';

export type { AppContainer, CreateContainerOptions };

export async function createContainer(options?: CreateContainerOptions): Promise<AppContainer> {
  const isTestOrMemory =
    options?.dbPath === ':memory:' || isTestEnvironment();
  const backupDir =
    options?.backupDir ??
    (isTestOrMemory
      ? path.join(os.tmpdir(), 'slr-test-backups')
      : getBackupRoot());
  const dbHandle = createDatabaseHandle(options?.dbPath);
  const migrationRes = await runMigrationsWithAutoBackup(dbHandle, {
    backupDir,
    isHotReloadRebuild: options?.isHotReloadRebuild,
  });

  let textsDbHandle: TextsDatabaseHandle | undefined;
  let textsDb: DatabaseHandle['sqlite'];

  if (options?.textsDb) {
    textsDb = options.textsDb;
  } else if (options?.textsDbPath || (!isTestOrMemory && options?.dbPath !== ':memory:')) {
    textsDbHandle = createTextsDatabaseHandle(options?.textsDbPath);
    textsDb = textsDbHandle.sqlite;
  } else {
    // In test environments without explicit textsDb/textsDbPath, reuse dbHandle.sqlite
    // so tests seeding via container.sqlite or relying on in-memory migrations work seamlessly.
    textsDb = dbHandle.sqlite;
  }

  const clock = new SystemClock();
  const projects = new SqliteProjectRepository(dbHandle.db);
  const protocols = new SqliteProtocolRepository(dbHandle.db);
  const identification = new SqliteIdentificationRepository(dbHandle.db);
  const screening = new SqliteScreeningRepository(
    dbHandle.db,
    dbHandle.sqlite
  );
  const fulltexts = new SqliteFulltextRepository(
    dbHandle.db,
    dbHandle.sqlite,
    textsDb
  );
  const validation = new SqliteValidationRepository(
    dbHandle.db,
    dbHandle.sqlite
  );
  const coding = new SqliteCodingRepository(
    dbHandle.db,
    dbHandle.sqlite
  );
  const snowball = new SqliteSnowballRepository(dbHandle.db);
  const reporting = new SqliteReportingRepository(
    dbHandle.db,
    dbHandle.sqlite
  );
  const journey = new SqliteJourneyRepository(dbHandle.sqlite, dbHandle.db);
  const llmProposals = new SqliteLlmProposalRepository(dbHandle.db);
  const modelConsistencyRuns = new SqliteModelConsistencyRepository(dbHandle.db);
  const hitlDecisions = new SqliteHitlDecisionRepository(dbHandle.db);
  const quoteVerifications = new SqliteQuoteVerificationRepository(
    dbHandle.db,
    dbHandle.sqlite
  );
  const technicalRemediation = new SqliteTechnicalRemediationRepository(dbHandle.sqlite);
  const fileDerivatives = new SqliteFileDerivativesRepository(dbHandle.db);
  const pdfTextExtractor =
    options?.pdfTextExtractor ?? new LocalPdfTextExtractor();
  const { unpaywallClient, pdfishClient, secondSourceClient } =
    await resolveExternalClients({
      sqlite: dbHandle.sqlite,
      isTestOrMemory,
      unpaywallClient: options?.unpaywallClient,
      pdfishClient: options?.pdfishClient,
      secondSourceClient: options?.secondSourceClient,
    });
  const protocolSeedLoader = new DocsProtocolSeedLoader(options?.docsDir);
  const templateLoader = new FileTemplateLoader(options?.templatesDir);
  const auditEvents = new SqliteAuditEventRepository(dbHandle.db);
  const appSettings = new SqliteAppSettingsRepository(dbHandle.db);
  appSettings.set(
    'system.deferredPendingMigrationsCount',
    migrationRes.deferredPendingCount ?? 0,
    clock.nowIso()
  );
  const vaultRepo = new SqliteVaultRepository(dbHandle.db);
  const geminiRequests = new SqliteGeminiRequestsRepository(dbHandle);
  const backups = new SqliteBackupRepository(dbHandle.db);
  const vaultCrypto = new AesGcmVaultCrypto();
  const vaultSession = new InMemoryVaultSession();
  const backupEngine = new SqliteBackupEngine(
    dbHandle.sqlite,
    backupDir,
    textsDb !== dbHandle.sqlite ? textsDb : undefined
  );
  const isWorker = options?.isWorker ?? true;
  const llmProvider = options?.llmProvider ?? (isWorker ? new CompositeLlmProvider(vaultSession, auditEvents) : new WebAppLlmProvider());
  const batchLlmProvider = options?.batchLlmProvider ?? (isWorker ? new CompositeBatchLlmProvider(vaultSession, isE2eMode()) : undefined);
  const modelRouter = new ModelProviderRouter(vaultSession, auditEvents);

  return {
    dbHandle,
    clock,
    projects,
    protocols,
    identification,
    screening,
    quoteVerifications,
    technicalRemediation,
    fileDerivatives,
    optimizeOversizedPdf: optimizeOversizedPdfFile,
    geminiRequests,
    fulltexts,
    validation,
    coding,
    snowball, reporting, journey, llmProposals, modelConsistencyRuns, hitlDecisions, renderPrismaSvgToPdf, pdfTextExtractor, unpaywallClient, pdfishClient, secondSourceClient,
    protocolSeedLoader,
    templateLoader,
    explorerBundleLoader: new ExplorerBundleLoader(),
    auditEvents,
    appSettings,
    vaultRepo,
    backups,
    vaultCrypto,
    vaultSession,
    backupEngine,
    llmProvider,
    batchLlmProvider,
    modelRouter,
    e2eMode: isE2eMode(),
    e2eProviders: getE2eProviders(),
    allowMockProvider: isE2eMode() || process.env.VITEST === 'true' || process.env.VITEST === '1',
    pdfLibraryDir: options?.pdfLibraryDir,
    sqlite: dbHandle.sqlite,
    textsDbHandle,
    textsDb,
    close(): void {
      try {
        dbHandle.sqlite.close();
      } finally {
        if (textsDbHandle) {
          try {
            textsDbHandle.close();
          } catch {
            // ignore close errors
          }
        }
      }
    },
  };
}

const MODULE_STAMP = `${Date.now()}_${Math.random()}`;
const DEV_CONTAINER_CLOSE_DELAY_MS = 65_000;

const globalForContainer = globalThis as unknown as {
  __slrContainerPromise?: Promise<AppContainer>;
  __slrContainerStamp?: string;
  __slrHasLoadedInitialContainer?: boolean;
};

/** Closes a replaced dev container after in-flight requests finish. */
export function scheduleDeferredContainerClose(
  containerPromise: Promise<AppContainer>,
  delayMs: number = DEV_CONTAINER_CLOSE_DELAY_MS
): void {
  containerPromise
    .then((c) => {
      const timer = setTimeout(() => {
        try {
          c.close();
        } catch {
          // ignore close error during hot-reload
        }
      }, delayMs);
      timer.unref?.();
    })
    .catch(() => {});
}

export function getDefaultContainer(): Promise<AppContainer> {
  const isDev = process.env.NODE_ENV !== 'production' && !process.env.VITEST && !process.env.PLAYWRIGHT;
  const isHotReloadRebuild = Boolean(
    isDev && globalForContainer.__slrHasLoadedInitialContainer && globalForContainer.__slrContainerStamp !== MODULE_STAMP
  );
  if (isDev && globalForContainer.__slrContainerStamp !== MODULE_STAMP) {
    if (globalForContainer.__slrContainerPromise) {
      scheduleDeferredContainerClose(globalForContainer.__slrContainerPromise);
      globalForContainer.__slrContainerPromise = undefined;
    }
    globalForContainer.__slrContainerStamp = MODULE_STAMP;
  }
  if (!globalForContainer.__slrContainerPromise) {
    logResolvedPdfRootOnce('Web');
    const pending = createContainer({ isWorker: false, isHotReloadRebuild }).catch((err) => {
      if (globalForContainer.__slrContainerPromise === pending) globalForContainer.__slrContainerPromise = undefined;
      throw err;
    });
    globalForContainer.__slrContainerPromise = pending;
    globalForContainer.__slrContainerStamp = MODULE_STAMP;
    globalForContainer.__slrHasLoadedInitialContainer = true;
  }
  return globalForContainer.__slrContainerPromise;
}
