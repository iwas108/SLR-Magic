import { parseRecordSearchQuery } from '@/domain/shared/record-search';

export function escapeSqlLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

export function buildSearchCondition(
  search: string,
  tableAlias = ''
): { readonly sql: string; readonly params: unknown[] } {
  const parsed = parseRecordSearchQuery(search);
  if (parsed.isEmpty) return { sql: '', params: [] };

  const col = (name: string) => (tableAlias ? `${tableAlias}.${name}` : name);

  if (parsed.isEmptyDoiQuery) {
    return {
      sql: `(COALESCE(TRIM(${col('doi_norm')}), '') = '' AND COALESCE(TRIM(${col('doi')}), '') = '')`,
      params: [],
    };
  }

  const orClauses: string[] = [];
  const params: unknown[] = [];

  if (parsed.idToken !== null) {
    orClauses.push(`LOWER(${col('record_id')}) LIKE ? ESCAPE '\\'`);
    params.push(`%${escapeSqlLike(parsed.idToken)}%`);
  }

  if (parsed.doiToken !== null) {
    const doiLike = `%${escapeSqlLike(parsed.doiToken)}%`;
    orClauses.push(`(LOWER(COALESCE(${col('doi')}, '')) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(${col('doi_norm')}, '')) LIKE ? ESCAPE '\\')`);
    params.push(doiLike, doiLike);
  } else {
    const haystackExpr = `LOWER(COALESCE(${col('record_id')}, '') || ' ' || COALESCE(${col('title')}, '') || ' ' || COALESCE(${col('authors')}, '') || ' ' || COALESCE(${col('doi')}, '') || ' ' || COALESCE(${col('doi_norm')}, '') || ' ' || COALESCE(${col('venue')}, '') || ' ' || COALESCE(CAST(${col('year')} AS TEXT), ''))`;
    const wordClauses: string[] = [];
    for (const w of parsed.words) {
      const escaped = `%${escapeSqlLike(w)}%`;
      const normWord = w.replace(/[^a-z0-9]+/g, '');
      if (normWord.length > 0 && normWord !== w) {
        wordClauses.push(`(${haystackExpr} LIKE ? ESCAPE '\\' OR ${col('title_norm')} LIKE ? ESCAPE '\\')`);
        params.push(escaped, `%${escapeSqlLike(normWord)}%`);
      } else {
        wordClauses.push(`${haystackExpr} LIKE ? ESCAPE '\\'`);
        params.push(escaped);
      }
    }
    orClauses.push(`(${wordClauses.join(' AND ')})`);
  }

  return { sql: `(${orClauses.join(' OR ')})`, params };
}

export function buildRunFeedSearchCondition(
  search: string
): { readonly sql: string; readonly params: unknown[] } {
  const parsed = parseRecordSearchQuery(search);
  if (parsed.isEmpty) return { sql: '', params: [] };

  const orClauses: string[] = [];
  const params: unknown[] = [];

  if (parsed.idToken !== null) {
    orClauses.push(`LOWER(cf.recordId) LIKE ? ESCAPE '\\'`);
    params.push(`%${escapeSqlLike(parsed.idToken)}%`);
  }

  if (parsed.words.length > 0) {
    const wordClauses: string[] = [];
    for (const w of parsed.words) {
      const escaped = `%${escapeSqlLike(w)}%`;
      wordClauses.push(
        `(LOWER(cf.recordId) LIKE ? ESCAPE '\\' OR LOWER(cf.title) LIKE ? ESCAPE '\\' OR COALESCE(CAST(cf.year AS TEXT), '') LIKE ? ESCAPE '\\')`
      );
      params.push(escaped, escaped, escaped);
    }
    orClauses.push(`(${wordClauses.join(' AND ')})`);
  }

  return { sql: `(${orClauses.join(' OR ')})`, params };
}
