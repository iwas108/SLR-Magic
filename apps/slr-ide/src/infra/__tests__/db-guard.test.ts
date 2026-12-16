import { describe, expect, it } from 'vitest';
import { createDatabaseHandle, isTestEnvironment } from '@/infra/db/connection';

describe('infra/db/connection (Test Database Guard)', () => {
  it('detects test environment from VITEST or NODE_ENV', () => {
    expect(isTestEnvironment()).toBe(true);
  });

  it('refuses to open data/slr.db in test environment', () => {
    expect(() => createDatabaseHandle('data/slr.db')).toThrow(
      /Refusing to connect to production database/
    );
  });

  it('allows :memory: and dedicated temp test databases in test environment', () => {
    const handle = createDatabaseHandle(':memory:');
    expect(handle.dbPath).toBe(':memory:');
    expect(handle.sqlite.open).toBe(true);
    handle.sqlite.close();
  });
});
