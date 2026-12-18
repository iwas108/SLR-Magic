import { isAbsoluteLocalPath, stripLocalPathsFromText, stripPathToBasename } from './bundle-security';
import type { WorkbenchArchiveDb } from './workbench-archive-types';

const FORBIDDEN_ARCHIVE_KEYS = new Set([
  'abstract',
  'pdf_stored_path',
  'pdfPath',
  'filePath',
  'rawRowJson',
  'raw_row_json',
  'costUsd',
  'totalCost',
  'apiKey',
  'email',
  'rawResponseText',
  'promptText',
  'fullText',
]);

const QUOTE_KEYS = new Set(['quote', 'evidenceText', 'evidence_text', 'quoteText']);
const QUOTE_CONTAINER_KEYS = new Set(['quotes', 'evidence', 'quoteSpans', 'verifiedQuotes']);
const HUMAN_NOTE_KEYS = new Set([
  'humanRationale',
  'humanNote',
  'rationale',
  'notes',
  'note',
  'latestDecisionNote',
]);

export function truncateQuoteWords(text: string, maxWords = 40): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  const words = trimmed.split(/\s+/);
  if (words.length <= maxWords) return trimmed;
  return `${words.slice(0, maxWords).join(' ')} ...`;
}

function sanitizeNode(
  value: unknown,
  includeHumanNotes: boolean,
  keyHint?: string,
  insideQuoteContainer = false,
): unknown {
  if (typeof value === 'string') {
    const isQuoteField =
      Boolean(keyHint && QUOTE_KEYS.has(keyHint)) || (insideQuoteContainer && keyHint === 'text');
    const cleaned = isQuoteField ? truncateQuoteWords(value, 40) : value;
    return stripLocalPathsFromText(cleaned);
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeNode(item, includeHumanNotes, undefined, insideQuoteContainer));
  }
  if (value !== null && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    const hasBackupFileName = typeof obj.backupFileName === 'string' && obj.backupFileName.trim().length > 0;
    for (const k in obj) {
      const v = obj[k];
      if (FORBIDDEN_ARCHIVE_KEYS.has(k)) continue;
      if (k.toLowerCase() === 'backuppath') {
        if (!hasBackupFileName && typeof v === 'string' && v.trim().length > 0) {
          out.backupFileName = stripPathToBasename(v);
        }
        continue;
      }
      if (!includeHumanNotes && HUMAN_NOTE_KEYS.has(k)) {
        out[k] = null;
        continue;
      }
      if (typeof v === 'string' && /(?:Path|Dir|Directory)$/.test(k) && isAbsoluteLocalPath(v)) {
        out[k] = stripPathToBasename(v);
        continue;
      }
      const nextInsideQuote = insideQuoteContainer || QUOTE_CONTAINER_KEYS.has(k);
      out[k] = sanitizeNode(v, includeHumanNotes, k, nextInsideQuote);
    }
    return out;
  }
  return value;
}

export function sanitizeWorkbenchArchive(
  raw: WorkbenchArchiveDb,
  includeHumanNotes: boolean
): WorkbenchArchiveDb {
  return sanitizeNode(raw, includeHumanNotes) as WorkbenchArchiveDb;
}
