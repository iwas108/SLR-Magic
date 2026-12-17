import { eq } from 'drizzle-orm';
import type { VaultRepositoryPort, VaultStorageRow } from '@/application/ports';
import type { DrizzleDb } from '../db/connection';
import { vaultTable } from '../db/schema';

const DEFAULT_VAULT_ID = 'default';

export class SqliteVaultRepository implements VaultRepositoryPort {
  constructor(private readonly db: DrizzleDb) {}

  getRow(): VaultStorageRow | null {
    const row = this.db
      .select()
      .from(vaultTable)
      .where(eq(vaultTable.id, DEFAULT_VAULT_ID))
      .get();
    if (!row) {
      return null;
    }
    return {
      id: row.id,
      kdfSaltHex: row.kdfSaltHex,
      kdfIterations: row.kdfIterations,
      verifierIvHex: row.verifierIvHex,
      verifierCiphertextHex: row.verifierCiphertextHex,
      verifierAuthTagHex: row.verifierAuthTagHex,
      secretsIvHex: row.secretsIvHex,
      secretsCiphertextHex: row.secretsCiphertextHex,
      secretsAuthTagHex: row.secretsAuthTagHex,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  saveRow(row: VaultStorageRow): void {
    this.db
      .insert(vaultTable)
      .values({
        id: row.id,
        kdfSaltHex: row.kdfSaltHex,
        kdfIterations: row.kdfIterations,
        verifierIvHex: row.verifierIvHex,
        verifierCiphertextHex: row.verifierCiphertextHex,
        verifierAuthTagHex: row.verifierAuthTagHex,
        secretsIvHex: row.secretsIvHex,
        secretsCiphertextHex: row.secretsCiphertextHex,
        secretsAuthTagHex: row.secretsAuthTagHex,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      })
      .onConflictDoUpdate({
        target: vaultTable.id,
        set: {
          kdfSaltHex: row.kdfSaltHex,
          kdfIterations: row.kdfIterations,
          verifierIvHex: row.verifierIvHex,
          verifierCiphertextHex: row.verifierCiphertextHex,
          verifierAuthTagHex: row.verifierAuthTagHex,
          secretsIvHex: row.secretsIvHex,
          secretsCiphertextHex: row.secretsCiphertextHex,
          secretsAuthTagHex: row.secretsAuthTagHex,
          updatedAt: row.updatedAt,
        },
      })
      .run();
  }

  deleteRow(): void {
    this.db.delete(vaultTable).where(eq(vaultTable.id, DEFAULT_VAULT_ID)).run();
  }
}
