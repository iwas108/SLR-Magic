import { createReadOnlyDatabaseHandle } from './db/connection';
import { SystemClock } from './clock/system-clock';
import type Database from 'better-sqlite3';
import { SqliteAppSettingsRepository } from './repositories/app-settings-repository';
import { SqliteAuditEventRepository } from './repositories/audit-event-repository';
import { SqliteCodingRepository } from './repositories/coding-repository';
import { SqliteFulltextRepository } from './repositories/fulltext-repository';
import { SqliteIdentificationRepository } from './repositories/identification-repository';
import { SqliteJourneyRepository } from './repositories/journey-repository';
import { SqliteProjectRepository } from './repositories/project-repository';
import { SqliteProtocolRepository } from './repositories/protocol-repository';
import { SqliteReportingRepository } from './repositories/reporting-repository';
import { SqliteScreeningRepository } from './repositories/screening-repository';
import { SqliteSnowballRepository } from './repositories/snowball-repository';
import { SqliteValidationRepository } from './repositories/validation-repository';
import { renderPrismaSvgToPdf } from './reporting/prisma-svg-to-pdf';
import { ExplorerBundleLoader } from './visual/explorer-bundle-loader';
import { FileTemplateLoader } from './visual/file-template-loader';

export interface ReadOnlyExportContainer {
  readonly dbPath: string;
  readonly sqlite: Database.Database;
  readonly clock: SystemClock;
  readonly projects: SqliteProjectRepository;
  readonly protocols: SqliteProtocolRepository;
  readonly identification: SqliteIdentificationRepository;
  readonly screening: SqliteScreeningRepository;
  readonly fulltexts: SqliteFulltextRepository;
  readonly validation: SqliteValidationRepository;
  readonly coding: SqliteCodingRepository;
  readonly snowball: SqliteSnowballRepository;
  readonly reporting: SqliteReportingRepository;
  readonly journey: SqliteJourneyRepository;
  readonly appSettings: SqliteAppSettingsRepository;
  readonly auditEvents: SqliteAuditEventRepository;
  readonly renderPrismaSvgToPdf: typeof renderPrismaSvgToPdf;
  readonly templateLoader: FileTemplateLoader;
  readonly explorerBundleLoader: ExplorerBundleLoader;
  close(): void;
}

export function createReadOnlyExportContainer(
  explicitDbPath?: string,
  options?: { readonly templatesDir?: string }
): ReadOnlyExportContainer {
  const { sqlite, db, dbPath } = createReadOnlyDatabaseHandle(explicitDbPath);

  return {
    dbPath,
    sqlite,
    clock: new SystemClock(),
    projects: new SqliteProjectRepository(db),
    protocols: new SqliteProtocolRepository(db),
    identification: new SqliteIdentificationRepository(db),
    screening: new SqliteScreeningRepository(db, sqlite),
    fulltexts: new SqliteFulltextRepository(db, sqlite, sqlite),
    validation: new SqliteValidationRepository(db, sqlite),
    coding: new SqliteCodingRepository(db, sqlite),
    snowball: new SqliteSnowballRepository(db),
    reporting: new SqliteReportingRepository(db, sqlite),
    journey: new SqliteJourneyRepository(sqlite),
    appSettings: new SqliteAppSettingsRepository(db),
    auditEvents: new SqliteAuditEventRepository(db),
    renderPrismaSvgToPdf,
    templateLoader: new FileTemplateLoader(options?.templatesDir),
    explorerBundleLoader: new ExplorerBundleLoader(),
    close(): void {
      sqlite.close();
    },
  };
}
