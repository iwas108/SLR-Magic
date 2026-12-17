import { createDatabaseHandle } from './connection';
import { runMigrationsWithAutoBackup } from './migrate';

async function main(): Promise<void> {
  const handle = createDatabaseHandle();
  try {
    await runMigrationsWithAutoBackup(handle);
  } finally {
    handle.sqlite.close();
  }
}

main().catch((err: unknown) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
