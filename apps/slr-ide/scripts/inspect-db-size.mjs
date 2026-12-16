import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

export function inspectDatabaseSize(dbPath) {
  const resolvedPath = path.resolve(process.cwd(), dbPath ?? 'data/slr.db');
  if (!fs.existsSync(resolvedPath)) {
    console.error(`Database not found: ${resolvedPath}`);
    return;
  }

  const stat = fs.statSync(resolvedPath);
  const totalMb = (stat.size / (1024 * 1024)).toFixed(2);
  console.log(`\n======================================================`);
  console.log(`Database Size Analysis: ${resolvedPath}`);
  console.log(`Total File Size: ${totalMb} MB (${stat.size.toLocaleString()} bytes)`);
  console.log(`======================================================\n`);

  const db = new Database(resolvedPath, { readonly: true, fileMustExist: true });

  // 1. Try sqlite_dbstat virtual table
  let hasDbstat = false;
  try {
    const test = db.prepare('SELECT 1 FROM dbstat LIMIT 1').get();
    hasDbstat = Boolean(test);
  } catch {
    hasDbstat = false;
  }

  if (hasDbstat) {
    console.log('--- Physical Storage by Table & Index (via dbstat) ---');
    const rows = db.prepare(`
      SELECT name,
             SUM(pgsize) AS total_bytes,
             COUNT(pageno) AS page_count,
             SUM(unused) AS unused_bytes
      FROM dbstat
      GROUP BY name
      ORDER BY total_bytes DESC
    `).all();

    console.table(
      rows.map((r) => ({
        Object: r.name,
        'Size (MB)': (r.total_bytes / (1024 * 1024)).toFixed(2),
        'Pages': r.page_count,
        'Unused (MB)': (r.unused_bytes / (1024 * 1024)).toFixed(2),
        '% of File': ((r.total_bytes / stat.size) * 100).toFixed(1) + '%',
      }))
    );
    db.close();
    return;
  }

  // 2. Fallback: Aggregate row counts and column text lengths
  console.log('--- Estimated Logical Data Volume by Table ---');
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
    .all()
    .map((r) => r.name);

  const results = [];

  for (const table of tables) {
    try {
      const countRow = db.prepare(`SELECT COUNT(*) AS cnt FROM "${table}"`).get();
      const count = countRow ? countRow.cnt : 0;

      const cols = db.prepare(`PRAGMA table_info("${table}")`).all();
      const textCols = cols.filter((c) =>
        ['TEXT', 'CLOB', 'BLOB'].some((t) => c.type.toUpperCase().includes(t))
      );

      let totalChars = 0;
      if (textCols.length > 0 && count > 0) {
        const sumExpr = textCols.map((c) => `COALESCE(LENGTH("${c.name}"), 0)`).join(' + ');
        const sumRow = db.prepare(`SELECT SUM(${sumExpr}) AS total_bytes FROM "${table}"`).get();
        totalChars = sumRow?.total_bytes ?? 0;
      }

      results.push({
        Table: table,
        Rows: count,
        'Est Data (MB)': (totalChars / (1024 * 1024)).toFixed(2),
        'Est Data (bytes)': totalChars,
      });
    } catch (err) {
      results.push({
        Table: table,
        Rows: 'ERROR',
        'Est Data (MB)': err.message,
        'Est Data (bytes)': 0,
      });
    }
  }

  results.sort((a, b) => (b['Est Data (bytes)'] || 0) - (a['Est Data (bytes)'] || 0));

  console.table(
    results.map((r) => ({
      Table: r.Table,
      Rows: typeof r.Rows === 'number' ? r.Rows.toLocaleString() : r.Rows,
      'Est Data (MB)': r['Est Data (MB)'],
    }))
  );

  db.close();
}

if (process.argv[1] && process.argv[1].endsWith('inspect-db-size.mjs')) {
  inspectDatabaseSize(process.argv[2]);
}
