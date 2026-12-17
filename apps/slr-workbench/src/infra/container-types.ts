import type {
  AppSettingsRepositoryPort,
  BatchLlmProviderPort,
  ExplorerBundleLoaderPort,
  FileTemplateLoaderPort,
  LlmProviderPort,
  PdfTextExtractorPort,
  PdfishClientPort,
  ScreeningRepositoryPort,
  SecondSourceClientPort,
  UnpaywallClientPort,
} from '@/application/ports';
import type { OversizedPdfOptimizerFn } from '@/application/ports/file-derivatives-ports';
import type { HitlDecisionRepositoryPort } from '@/application/ports/hitl-ports';
import type { JourneyRepositoryPort } from '@/application/ports/journey-ports';
import type {
  LlmProposalRepositoryPort,
  ModelConsistencyRepositoryPort,
} from '@/application/ports/model-consistency-ports';
import type { QuoteVerificationRepositoryPort } from '@/application/ports/quote-verification-ports';
import type { BackupUseCaseDeps } from '@/application/use-cases/backup-use-cases';
import type { CodingAmendmentDeps } from '@/application/use-cases/coding-amendment-use-cases';
import type { CodingUseCaseDeps } from '@/application/use-cases/coding-use-cases';
import type { FulltextUseCaseDeps } from '@/application/use-cases/fulltext-dto';
import type { ProjectUseCaseDeps } from '@/application/use-cases/project-use-cases';
import type { ProtocolUseCaseDeps } from '@/application/use-cases/protocol-use-cases';
import type { ReportingUseCaseDeps } from '@/application/use-cases/reporting-use-cases';
import type { ScreeningUseCaseDeps } from '@/application/use-cases/screening-dto';
import type { IdentificationUseCaseDeps } from '@/application/use-cases/search-and-import-use-cases';
import type { SnowballSecondSourceDeps } from '@/application/use-cases/snowball-second-source-use-cases';
import type { SnowballUseCaseDeps } from '@/application/use-cases/snowball-use-cases';
import type { SystemUseCaseDeps } from '@/application/use-cases/system-use-cases';
import type { ValidationUseCaseDeps } from '@/application/use-cases/validation-dto';
import type { VaultUseCaseDeps } from '@/application/use-cases/vault-use-cases';
import type { DatabaseHandle } from './db/connection';
import type { TextsDatabaseHandle } from './db/texts-db';
import type { ModelProviderRouter } from './llm/model-provider-router';
import type { SqliteFileDerivativesRepository } from './repositories/fulltext-derivatives-repository';
import type { SqliteGeminiRequestsRepository } from './repositories/gemini-requests-repository';
import type { SqliteTechnicalRemediationRepository } from './repositories/technical-remediation-repository';

export interface AppContainer
  extends ProjectUseCaseDeps,
    ProtocolUseCaseDeps,
    VaultUseCaseDeps,
    BackupUseCaseDeps,
    SystemUseCaseDeps,
    IdentificationUseCaseDeps,
    ScreeningUseCaseDeps,
    FulltextUseCaseDeps,
    ValidationUseCaseDeps,
    CodingUseCaseDeps,
    CodingAmendmentDeps,
    SnowballUseCaseDeps,
    SnowballSecondSourceDeps,
    ReportingUseCaseDeps {
  readonly dbHandle: DatabaseHandle;
  readonly textsDbHandle?: TextsDatabaseHandle;
  readonly screening: ScreeningRepositoryPort;
  readonly journey: JourneyRepositoryPort;
  readonly llmProposals: LlmProposalRepositoryPort;
  readonly modelConsistencyRuns: ModelConsistencyRepositoryPort;
  readonly hitlDecisions: HitlDecisionRepositoryPort;
  readonly geminiRequests: SqliteGeminiRequestsRepository;
  readonly quoteVerifications: QuoteVerificationRepositoryPort;
  readonly technicalRemediation: SqliteTechnicalRemediationRepository;
  readonly fileDerivatives: SqliteFileDerivativesRepository;
  readonly optimizeOversizedPdf: OversizedPdfOptimizerFn;
  readonly secondSourceClient: SecondSourceClientPort;
  readonly templateLoader: FileTemplateLoaderPort;
  readonly explorerBundleLoader: ExplorerBundleLoaderPort;
  readonly sqlite: DatabaseHandle['sqlite'];
  readonly textsDb: DatabaseHandle['sqlite'];
  readonly appSettings: AppSettingsRepositoryPort;
  readonly modelRouter: ModelProviderRouter;
  close(): void;
}

export interface CreateContainerOptions {
  readonly dbPath?: string;
  readonly textsDbPath?: string;
  readonly textsDb?: DatabaseHandle['sqlite'];
  readonly backupDir?: string;
  readonly docsDir?: string;
  readonly templatesDir?: string;
  readonly isWorker?: boolean;
  readonly isHotReloadRebuild?: boolean;
  readonly llmProvider?: LlmProviderPort;
  readonly batchLlmProvider?: BatchLlmProviderPort;
  readonly pdfTextExtractor?: PdfTextExtractorPort;
  readonly unpaywallClient?: UnpaywallClientPort;
  readonly pdfishClient?: PdfishClientPort;
  readonly secondSourceClient?: SecondSourceClientPort;
  readonly pdfLibraryDir?: string;
}
