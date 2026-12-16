import { describe, expect, it } from 'vitest';
import {
  encodeRandomPart,
  encodeTimePart,
  generateUlid,
  isValidUlid,
} from '@/domain/shared/ulid';
import {
  createProjectEntity,
  renameProjectEntity,
  validateProjectDescription,
  validateProjectName,
} from '@/domain/project/project';
import {
  isSupportedSecretKey,
  maskSecretValue,
  summarizeSecrets,
  validateVaultPassword,
} from '@/domain/vault/vault-policy';
import {
  formatBackupFileName,
  isBackupTrigger,
  shouldRunAutoMigrationBackup,
} from '@/domain/backup/backup-policy';
import { evaluateWorkerLiveness } from '@/domain/worker/heartbeat';
import { GEMINI_REQUEST_KINDS, GEMINI_REQUEST_STATUSES } from '@/domain/worker/gemini-requests-types';

describe('domain/shared/ulid', () => {
  it('generates valid 26-char Crockford Base32 ULIDs and validates them', () => {
    const bytes = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    const ulid = generateUlid(1760695200000, bytes);
    expect(ulid).toHaveLength(26);
    expect(isValidUlid(ulid)).toBe(true);
    expect(isValidUlid('invalid-id')).toBe(false);
  });

  it('rejects invalid timestamps and random byte lengths', () => {
    expect(() => encodeTimePart(-1)).toThrow('non-negative 48-bit integer');
    expect(() => encodeTimePart(1.5)).toThrow('non-negative 48-bit integer');
    expect(() => encodeTimePart(0x1000000000000)).toThrow(
      'non-negative 48-bit integer'
    );
    expect(() => encodeRandomPart(new Uint8Array(9))).toThrow(
      'exactly 10 bytes'
    );
  });
});

describe('domain/project/project', () => {
  const validId = generateUlid(
    1760695200000,
    new Uint8Array([10, 20, 30, 40, 50, 60, 70, 80, 90, 100])
  );
  const nowIso = '2026-10-17T10:00:00.000Z';

  it('validates project names and descriptions', () => {
    expect(validateProjectName('   ')).toEqual({
      ok: false,
      error: 'Project name is required.',
    });
    expect(validateProjectName('A'.repeat(121))).toEqual({
      ok: false,
      error: 'Project name must be at most 120 characters.',
    });
    expect(validateProjectName('  Edge Digital Twins SLR  ')).toEqual({
      ok: true,
      value: 'Edge Digital Twins SLR',
    });
    expect(validateProjectDescription('D'.repeat(1001))).toEqual({
      ok: false,
      error: 'Project description must be at most 1000 characters.',
    });
    expect(validateProjectDescription('  Protocol v2  ')).toEqual({
      ok: true,
      value: 'Protocol v2',
    });
  });

  it('creates and renames project entities with full validation', () => {
    expect(
      createProjectEntity({ id: 'bad', name: 'Valid', nowIso })
    ).toEqual({
      ok: false,
      error: 'Project ID must be a valid ULID.',
    });
    expect(createProjectEntity({ id: validId, name: '', nowIso }).ok).toBe(
      false
    );
    expect(
      createProjectEntity({
        id: validId,
        name: 'Valid',
        description: 'X'.repeat(1001),
        nowIso,
      }).ok
    ).toBe(false);

    const created = createProjectEntity({
      id: validId,
      name: 'Edge DT Review',
      nowIso,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.value.description).toBe('');

    expect(
      renameProjectEntity(created.value, {
        name: ' ',
        nowIso: '2026-10-17T11:00:00.000Z',
      }).ok
    ).toBe(false);
    expect(
      renameProjectEntity(created.value, {
        name: 'Updated',
        description: 'Y'.repeat(1001),
        nowIso: '2026-10-17T11:00:00.000Z',
      }).ok
    ).toBe(false);

    const renamedKeepDesc = renameProjectEntity(created.value, {
      name: 'Updated Title',
      nowIso: '2026-10-17T11:00:00.000Z',
    });
    expect(renamedKeepDesc).toEqual({
      ok: true,
      value: {
        ...created.value,
        name: 'Updated Title',
        updatedAt: '2026-10-17T11:00:00.000Z',
      },
    });

    const renamedWithDesc = renameProjectEntity(created.value, {
      name: 'Updated Title 2',
      description: 'New description',
      nowIso: '2026-10-17T12:00:00.000Z',
    });
    expect(renamedWithDesc).toEqual({
      ok: true,
      value: {
        ...created.value,
        name: 'Updated Title 2',
        description: 'New description',
        updatedAt: '2026-10-17T12:00:00.000Z',
      },
    });
  });
});

describe('domain/vault/vault-policy', () => {
  it('validates password bounds, supported keys, and secret masking', () => {
    expect(validateVaultPassword('short')).toEqual({
      ok: false,
      error: 'Vault password must be at least 8 characters.',
    });
    expect(validateVaultPassword('p'.repeat(257))).toEqual({
      ok: false,
      error: 'Vault password must be at most 256 characters.',
    });
    expect(validateVaultPassword('correct-horse-battery')).toEqual({
      ok: true,
      value: 'correct-horse-battery',
    });

    expect(isSupportedSecretKey('GEMINI_API_KEY')).toBe(true);
    expect(isSupportedSecretKey('UNPAYWALL_EMAIL')).toBe(true);
    expect(isSupportedSecretKey('OPENCITATIONS_TOKEN')).toBe(true);
    expect(isSupportedSecretKey('SEMANTIC_SCHOLAR_API_KEY')).toBe(true);
    expect(isSupportedSecretKey('UNKNOWN_KEY')).toBe(false);

    expect(maskSecretValue('   ')).toBe('');
    expect(maskSecretValue('abc123')).toBe('••••••••');
    expect(maskSecretValue('AIzaSyD-1234567890abcd')).toBe('••••••••abcd');

    const summary = summarizeSecrets({
      GEMINI_API_KEY: 'AIzaSyD-1234567890abcd',
      UNPAYWALL_EMAIL: 'researcher@example.edu',
      OPENCITATIONS_TOKEN: 'oc-token-1234',
      SEMANTIC_SCHOLAR_API_KEY: 's2-key-5678',
    });
    expect(summary).toEqual({
      GEMINI_API_KEY: { configured: true, maskedPreview: '••••••••abcd' },
      OPENAI_API_KEY: { configured: false, maskedPreview: '' }, ANTHROPIC_API_KEY: { configured: false, maskedPreview: '' }, OPENROUTER_API_KEY: { configured: false, maskedPreview: '' },
      CUSTOM_OPENAI_API_KEY: { configured: false, maskedPreview: '' },
      UNPAYWALL_EMAIL: { configured: true, maskedPreview: '••••••••.edu' }, OPENCITATIONS_TOKEN: { configured: true, maskedPreview: '••••••••1234' },
      SEMANTIC_SCHOLAR_API_KEY: { configured: true, maskedPreview: '••••••••5678' },
    });

    const emptySummary = summarizeSecrets({});
    expect(emptySummary.GEMINI_API_KEY.configured).toBe(false);
    expect(emptySummary.UNPAYWALL_EMAIL.configured).toBe(false);
    expect(emptySummary.OPENCITATIONS_TOKEN.configured).toBe(false);
    expect(emptySummary.SEMANTIC_SCHOLAR_API_KEY.configured).toBe(false);
  });
});

describe('domain/backup and domain/worker', () => {
  it('validates triggers, backup filenames, auto-backup policy, and worker liveness', () => {
    expect(isBackupTrigger('MANUAL')).toBe(true);
    expect(isBackupTrigger('INVALID')).toBe(false);
    expect(
      formatBackupFileName('PRE_MIGRATION', '2026-10-17T10:20:30.400Z')
    ).toBe('slr-backup-pre_migration-2026-10-17T10-20-30-400Z.db');
    expect(() => formatBackupFileName('MANUAL', '   ')).toThrow(
      'cannot be empty'
    );

    expect(
      shouldRunAutoMigrationBackup({
        databaseExists: true,
        databaseSizeBytes: 4096,
        pendingMigrationsCount: 1,
        automaticBackups: 'EVERY_PRODUCTION_RUN',
      })
    ).toBe(true);
    expect(
      shouldRunAutoMigrationBackup({
        databaseExists: true,
        databaseSizeBytes: 4096,
        pendingMigrationsCount: 1,
        automaticBackups: 'OFF',
      })
    ).toBe(false);
    expect(
      shouldRunAutoMigrationBackup({
        databaseExists: true,
        databaseSizeBytes: 4096,
        pendingMigrationsCount: 1,
      })
    ).toBe(false);
    expect(
      shouldRunAutoMigrationBackup({
        databaseExists: false,
        databaseSizeBytes: 0,
        pendingMigrationsCount: 1,
        automaticBackups: 'EVERY_PRODUCTION_RUN',
      })
    ).toBe(false);
    expect(
      shouldRunAutoMigrationBackup({
        databaseExists: true,
        databaseSizeBytes: 4096,
        pendingMigrationsCount: 0,
        automaticBackups: 'EVERY_PRODUCTION_RUN',
      })
    ).toBe(false);

    const nowMs = Date.parse('2026-10-17T10:00:20.000Z');
    expect(evaluateWorkerLiveness(null, nowMs).state).toBe('OFFLINE');
    expect(
      evaluateWorkerLiveness(
        { pid: 100, status: 'IDLE', startedAt: 'bad', lastBeatAt: 'not-a-date', activeRunId: null, activeJobId: null },
        nowMs
      ).state
    ).toBe('OFFLINE');
    expect(evaluateWorkerLiveness({
      pid: 4321, status: 'IDLE', startedAt: '2026-10-17T10:00:00.000Z',
      lastBeatAt: '2026-10-17T10:00:15.000Z', activeRunId: null, activeJobId: null, geminiKeyAvailable: true,
    }, nowMs)).toEqual({
      online: true, state: 'ONLINE', ageMs: 5000, pid: 4321, startedAt: '2026-10-17T10:00:00.000Z',
      vaultUnlocked: true, geminiKeyAvailable: true, openAiKeyAvailable: false, anthropicKeyAvailable: false,
      openRouterKeyAvailable: false, customOpenAiKeyAvailable: false,
      openCitationsTokenAvailable: false, semanticScholarKeyAvailable: false, inFlightCalls: 0, queuedRequests: 0,
    });
    expect(evaluateWorkerLiveness({
      pid: 4321, status: 'BUSY', startedAt: '2026-10-17T10:00:00.000Z',
      lastBeatAt: '2026-10-17T10:00:00.000Z', activeRunId: 'run-1', activeJobId: 'job-1',
    }, nowMs)).toEqual({
      online: false, state: 'STALE', ageMs: 20000, pid: 4321, startedAt: '2026-10-17T10:00:00.000Z',
      vaultUnlocked: false, geminiKeyAvailable: false, openAiKeyAvailable: false, anthropicKeyAvailable: false,
      openRouterKeyAvailable: false, customOpenAiKeyAvailable: false,
      openCitationsTokenAvailable: false, semanticScholarKeyAvailable: false, inFlightCalls: 0, queuedRequests: 0,
    });
  });

  it('validates gemini request kinds and statuses constants', () => {
    expect(GEMINI_REQUEST_KINDS).not.toContain('COUNT_TOKENS');
    expect(GEMINI_REQUEST_KINDS).toContain('CONNECTION_TEST');
    expect(GEMINI_REQUEST_KINDS).toContain('REFRESH_MODELS');
    expect(GEMINI_REQUEST_STATUSES).toContain('QUEUED');
    expect(GEMINI_REQUEST_STATUSES).toContain('RUNNING');
    expect(GEMINI_REQUEST_STATUSES).toContain('DONE');
    expect(GEMINI_REQUEST_STATUSES).toContain('FAILED');
  });
});
