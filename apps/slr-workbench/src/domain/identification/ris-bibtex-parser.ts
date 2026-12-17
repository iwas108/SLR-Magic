import { stripUtf8Bom } from './normalizer';
import type { MappedImportRow } from './types';

export function parseRis(rawText: string): ReadonlyArray<MappedImportRow> {
  const text = stripUtf8Bom(rawText);
  const lines = text.split(/\r?\n/);
  const rows: MappedImportRow[] = [];

  let currentFields: Record<string, string[]> = {};
  let currentTag: string | null = null;
  let inRecord = false;

  const flushRecord = (): void => {
    const first = (tags: ReadonlyArray<string>): string => {
      for (const t of tags) {
        const vals = currentFields[t];
        if (vals && vals[0]?.trim()) {
          return vals[0].trim();
        }
      }
      return '';
    };

    const joinUnique = (tags: ReadonlyArray<string>, separator = '; '): string => {
      const seen = new Set<string>();
      const collected: string[] = [];
      for (const t of tags) {
        for (const raw of currentFields[t] ?? []) {
          const v = raw.trim();
          if (v && !seen.has(v)) {
            seen.add(v);
            collected.push(v);
          }
        }
      }
      return collected.join(separator);
    };

    const rawRow: Record<string, string> = {};
    for (const [k, v] of Object.entries(currentFields)) {
      rawRow[k] = v.join('; ');
    }

    rows.push({
      rowIndex: rows.length + 1,
      title: first(['TI', 'T1', 'CT']),
      abstract: joinUnique(['AB', 'N2'], ' '),
      authors: joinUnique(['AU', 'A1'], '; '),
      year: first(['PY', 'Y1', 'DA']),
      doi: first(['DO', 'DI']),
      authorKeywords: '',
      indexTerms: joinUnique(['KW', 'DE']),
      venue: first(['JO', 'T2', 'JF', 'BT', 'SO']),
      documentType: first(['TY', 'M3']),
      dbRecordId: first(['AN', 'ID', 'UT']),
      citationCount: '',
      rawRow,
    });
    currentFields = {};
    currentTag = null;
  };

  for (const rawLine of lines) {
    const tagMatch = /^([A-Z0-9]{2})\s{1,2}-\s?(.*)$/.exec(rawLine);
    if (tagMatch) {
      const tag = tagMatch[1]!;
      const val = tagMatch[2]!.trim();
      if (tag === 'TY') {
        if (inRecord) {
          flushRecord();
        }
        inRecord = true;
      }
      if (tag === 'ER') {
        if (inRecord) {
          flushRecord();
        }
        inRecord = false;
        continue;
      }
      inRecord = true;
      currentTag = tag;
      const existing = currentFields[tag] ?? [];
      existing.push(val);
      currentFields[tag] = existing;
    } else if (inRecord && currentTag && rawLine.trim().length > 0) {
      const existing = currentFields[currentTag]!;
      existing[existing.length - 1] =
        `${existing[existing.length - 1]!} ${rawLine.trim()}`.trim();
    }
  }

  if (inRecord) {
    flushRecord();
  }

  return rows;
}

export function parseBibtex(rawText: string): ReadonlyArray<MappedImportRow> {
  const text = stripUtf8Bom(rawText);
  const rows: MappedImportRow[] = [];
  const entryRegex = /@([a-zA-Z]+)\s*\{\s*([^,\s]+)\s*,/g;

  let match: RegExpExecArray | null;
  while ((match = entryRegex.exec(text)) !== null) {
    const entryType = match[1]!.toLowerCase();
    if (entryType === 'string' || entryType === 'preamble' || entryType === 'comment') {
      continue;
    }
    const citationKey = match[2]!.trim();
    let idx = match.index + match[0].length;
    let depth = 1;
    while (idx < text.length && depth > 0) {
      if (text[idx] === '\\') {
        idx += 2;
        continue;
      }
      if (text[idx] === '{') depth += 1;
      else if (text[idx] === '}') depth -= 1;
      idx += 1;
    }
    const body = text.slice(match.index + match[0].length, idx - 1);
    const fields = parseBibtexFields(body);

    rows.push({
      rowIndex: rows.length + 1,
      title: stripBibtexBraces(fields['title'] ?? ''),
      abstract: stripBibtexBraces(fields['abstract'] ?? ''),
      authors: (fields['author'] ?? '').replace(/\s+and\s+/gi, '; '),
      year: fields['year'] ?? '',
      doi: fields['doi'] ?? '',
      authorKeywords: stripBibtexBraces(fields['author_keywords'] ?? fields['keywords'] ?? ''),
      indexTerms: stripBibtexBraces(fields['keywords_plus'] ?? ''),
      venue: stripBibtexBraces(fields['journal'] ?? fields['booktitle'] ?? ''),
      documentType: entryType,
      dbRecordId: citationKey,
      citationCount: '',
      rawRow: { entryType, citationKey, ...fields },
    });
  }

  return rows;
}

function parseBibtexFields(body: string): Record<string, string> {
  const fields: Record<string, string> = {};
  let i = 0;

  while (i < body.length) {
    while (i < body.length && /[\s,]/.test(body[i]!)) i += 1;
    if (i >= body.length) break;

    const eqIdx = body.indexOf('=', i);
    if (eqIdx === -1) break;
    const key = body.slice(i, eqIdx).trim().toLowerCase();
    i = eqIdx + 1;
    while (i < body.length && /\s/.test(body[i]!)) i += 1;

    let value = '';
    if (body[i] === '{') {
      let braceDepth = 1;
      i += 1;
      const start = i;
      while (i < body.length && braceDepth > 0) {
        if (body[i] === '{') braceDepth += 1;
        else if (body[i] === '}') braceDepth -= 1;
        i += 1;
      }
      value = body.slice(start, i - 1);
    } else if (body[i] === '"') {
      i += 1;
      const start = i;
      while (i < body.length && body[i] !== '"') {
        if (body[i] === '\\') i += 1;
        i += 1;
      }
      value = body.slice(start, i);
      i += 1;
    } else {
      const start = i;
      while (i < body.length && body[i] !== ',' && body[i] !== '\n') {
        i += 1;
      }
      value = body.slice(start, i);
    }

    fields[key] = value.replace(/\s+/g, ' ').trim();
  }

  return fields;
}

function stripBibtexBraces(raw: string): string {
  return raw
    .replaceAll('\\{', '__BIB_LBRACE__')
    .replaceAll('\\}', '__BIB_RBRACE__')
    .replace(/[{}]/g, '')
    .replaceAll('__BIB_LBRACE__', '{')
    .replaceAll('__BIB_RBRACE__', '}');
}
