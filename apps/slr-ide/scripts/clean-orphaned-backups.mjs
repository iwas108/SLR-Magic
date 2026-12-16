import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

const rootDir = process.cwd();
const dbPath = path.join(rootDir, 'data', 'slr.db');
const backupsDir = path.join(rootDir, 'backups');

if (!fs.existsSync(backupsDir)) {
  console.log('[clean-backups] backups/ directory does not exist.');
  process.exit(0);
}

const keepBasenames = new Set();

if (fs.existsSync(dbPath)) {
  try {
    const db = new Database(dbPath, { readonly: true });
    const rows = db.prepare('SELECT file_path FROM backups').all();
    for (const row of rows) {
      if (row.file_path) {
        keepBasenames.add(path.basename(row.file_path));
      }
    }
    db.close();
  } catch (err) {
    console.warn('[clean-backups] Could not read backups table from data/slr.db:', err.message);
  }
}

const entries = fs.readdirSync(backupsDir, { withFileTypes: true });
let deletedCount = 0;
let bytesFreed = 0;
let preservedCount = 0;

for (const entry of entries) {
  if (entry.isDirectory()) {
    continue;
  }
  const name = entry.name;
  // Preserve any file referenced in data/slr.db
  if (keepBasenames.has(name)) {
    preservedCount++;
    continue;
  }
  // Only target orphaned pre_run test artifacts; leave manual, migration, and snapshot dbs alone
  if (name.startsWith('slr-backup-pre_run-') && name.endsWith('.db')) {
    const fullPath = path.join(backupsDir, name);
    try {
      const stats = fs.statSync(fullPath);
      bytesFreed += stats.size;
      fs.unlinkSync(fullPath);
      deletedCount++;
    } catch (err) {
      console.warn(`[clean-backups] Failed to remove ${name}:`, err.message);
    }
  } else {
    preservedCount++;
  }
}

const freedMb = (bytesFreed / (1024 * 1024)).toFixed(2);
console.log(`[clean-backups] Deleted ${deletedCount} orphaned test backup file(s) (${freedMb} MB freed). Preserved ${preservedCount} backup file(s).`);
