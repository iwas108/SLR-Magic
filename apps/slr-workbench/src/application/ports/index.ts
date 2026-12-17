import type { Project } from '@/domain/project/project';
import type { BackupRecord } from '@/domain/backup/backup-policy';
import type { VaultSecretsMap } from '@/domain/vault/vault-policy';
import type { Codebook } from '@/domain/protocol/codebook-types';
import type { ProtocolDraftReferences } from '@/domain/protocol/protocol-discard';
import type {
  ProtocolPrompts,
  ProtocolVersion,
} from '@/domain/protocol/protocol-version';

export interface ClockPort {
  nowMs(): number;
  nowIso(): string;
  randomBytes(size: number): Uint8Array;
}

export interface ProjectRepositoryPort {
  listAll(): Project[];
  findById(projectId: string): Project | null;
  insert(project: Project): void;
  update(projectId: string, project: Project): void;
  delete(projectId: string): boolean;
}

export interface ProtocolRepositoryPort {
  listByProject(projectId: string): ProtocolVersion[];
  findById(projectId: string, protocolVersionId: string): ProtocolVersion | null;
  insert(projectId: string, protocol: ProtocolVersion): void;
  updateDraft(projectId: string, protocol: ProtocolVersion): void;
  freeze(projectId: string, protocol: ProtocolVersion): void;
  supersedeDraft(projectId: string, protocolVersionId: string): void;
  supersedeAndInsert(projectId: string, supersedeId: string | null, newDraft: ProtocolVersion): void;
  countReferences(projectId: string, protocolVersionId: string): ProtocolDraftReferences;
  deleteDraft(projectId: string, protocolVersionId: string): void;
}

export interface ProtocolSeedPack {
  readonly prompts: ProtocolPrompts;
  readonly stage1to3Schemas: {
    readonly stage1: Record<string, unknown>;
    readonly stage2: Record<string, unknown>;
    readonly stage3: Record<string, unknown>;
    readonly stage4?: Record<string, unknown>;
  };
  readonly codebook: Codebook;
}

export interface ProtocolSeedLoaderPort {
  loadDocsSeedPack(): ProtocolSeedPack;
}

export interface AuditEventRecord {
  readonly id: string;
  readonly projectId: string | null;
  readonly eventType: string;
  readonly entityType: string;
  readonly entityId: string;
  readonly payloadJson: string;
  readonly createdAt: string;
}

export interface AuditEventRepositoryPort {
  insertProjectScoped(
    projectId: string,
    event: Omit<AuditEventRecord, 'projectId'>
  ): void;
  insertGlobal(event: Omit<AuditEventRecord, 'projectId'>): void;
  listByProject(projectId: string): AuditEventRecord[];
  listGlobal(limit?: number): AuditEventRecord[];
  findLatestByEntityAndType?(
    projectId: string,
    entityId: string,
    eventType: string
  ): AuditEventRecord | null;
}

export interface AppSettingsRepositoryPort {
  get<T>(key: string): T | null;
  set<T>(key: string, value: T, updatedAt: string): void;
  deleteKey?(key: string): void;
  deleteByPrefix?(prefix: string): number;
}

export interface VaultStorageRow {
  readonly id: string;
  readonly kdfSaltHex: string;
  readonly kdfIterations: number;
  readonly verifierIvHex: string;
  readonly verifierCiphertextHex: string;
  readonly verifierAuthTagHex: string;
  readonly secretsIvHex: string;
  readonly secretsCiphertextHex: string;
  readonly secretsAuthTagHex: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface VaultRepositoryPort {
  getRow(): VaultStorageRow | null;
  saveRow(row: VaultStorageRow): void;
  deleteRow(): void;
}

export interface VaultCryptoPort {
  initializeVault(
    password: string,
    initialSecrets: VaultSecretsMap,
    nowIso: string
  ): VaultStorageRow;
  unlockSecrets(
    password: string,
    row: VaultStorageRow
  ):
    | { readonly ok: true; readonly secrets: VaultSecretsMap }
    | { readonly ok: false; readonly error: string };
  encryptSecretsWithPassword(
    password: string,
    row: VaultStorageRow,
    secrets: VaultSecretsMap,
    nowIso: string
  ):
    | { readonly ok: true; readonly updatedRow: VaultStorageRow }
    | { readonly ok: false; readonly error: string };
}

export interface VaultSessionPort {
  isUnlocked(): boolean;
  getUnlockedSecrets(): VaultSecretsMap | null;
  getSessionPassword(): string | null;
  setUnlocked(password: string, secrets: VaultSecretsMap): void;
  clear(): void;
}

export interface BackupRepositoryPort {
  insert(record: BackupRecord): void;
  listAll(): BackupRecord[];
  findById(id: string): BackupRecord | null;
  deleteById(id: string): void;
}

export interface BackupProgressInfo {
  readonly totalPages: number;
  readonly remainingPages: number;
}

export interface BackupVerificationResult {
  readonly ok: boolean;
  readonly integrityOk: boolean;
  readonly migrationCountMatch: boolean;
  readonly immutableTablesMatch: boolean;
  readonly appliedMigrationsBackup: number;
  readonly appliedMigrationsLive: number;
  readonly tableCounts: Readonly<Record<string, { readonly backup: number; readonly live: number }>>;
  readonly error?: string;
}

export interface BackupEnginePort {
  createDatabaseBackupFile(
    fileName: string,
    onProgress?: (progress: BackupProgressInfo) => void
  ): Promise<{
    readonly filePath: string;
    readonly fileSha256: string;
    readonly sizeBytes: number;
  }>;
  restoreDatabaseFromFile(sourceFilePath: string): Promise<void>;
  verifyDatabaseBackupFile(sourceFilePath: string): Promise<BackupVerificationResult>;
  deleteBackupFile(filePath: string): Promise<void>;
}

export * from './identification-ports';
export * from './screening-ports';
export * from './fulltext-ports';
export * from './validation-ports';
export * from './coding-ports';
export * from './snowball-ports';
export * from './second-source-ports';
export * from './reporting-ports';
export * from './visual-ports';
export * from './model-consistency-ports';
export * from './hitl-ports';
export * from './prompt-lab-ports';


