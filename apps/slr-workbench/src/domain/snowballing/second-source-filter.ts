import type { SecondSourceMetadata } from './second-source-types';

const INELIGIBLE_CROSSREF_TYPES = new Set([
  'book',
  'book-chapter',
  'book-section',
  'book-part',
  'edited-book',
  'monograph',
  'reference-book',
  'reference-entry',
  'proceedings',
  'dataset',
  'dissertation',
  'editorial',
  'erratum',
  'correction',
  'letter',
  'note',
  'other',
  'peer-review',
  'posted-content',
  'report',
  'report-component',
  'retraction',
  'review',
  'standard',
  'component',
  'grant',
  'journal-issue',
  'journal-volume',
]);

const INELIGIBLE_S2_TYPES = new Set([
  'review',
  'metaanalysis',
  'editorial',
  'book',
  'booksection',
  'lettersandcomments',
  'news',
  'dataset',
]);

export function classifyProtocol8DocumentType(input: {
  readonly crossrefType?: string | null;
  readonly s2PublicationTypes?: ReadonlyArray<string>;
}): {
  readonly status: 'ELIGIBLE' | 'INELIGIBLE' | 'UNKNOWN';
  readonly normalizedType: string;
  readonly reason: string | null;
} {
  const s2Types = (input.s2PublicationTypes ?? []).map((t) =>
    t.trim().toLowerCase()
  );
  for (const t of s2Types) {
    if (INELIGIBLE_S2_TYPES.has(t)) {
      return {
        status: 'INELIGIBLE',
        normalizedType: t,
        reason: `ineligible document type (${t})`,
      };
    }
  }
  if (s2Types.includes('conference')) {
    return { status: 'ELIGIBLE', normalizedType: 'Conference paper', reason: null };
  }
  if (s2Types.includes('journalarticle')) {
    return { status: 'ELIGIBLE', normalizedType: 'Article', reason: null };
  }

  const cr = input.crossrefType?.trim().toLowerCase() ?? '';
  if (cr === 'journal-article') {
    return { status: 'ELIGIBLE', normalizedType: 'Article', reason: null };
  }
  if (cr === 'proceedings-article') {
    return {
      status: 'ELIGIBLE',
      normalizedType: 'Conference paper',
      reason: null,
    };
  }
  if (cr && INELIGIBLE_CROSSREF_TYPES.has(cr)) {
    return {
      status: 'INELIGIBLE',
      normalizedType: cr,
      reason: `ineligible document type (${cr})`,
    };
  }

  return { status: 'UNKNOWN', normalizedType: cr, reason: null };
}

export function classifyProtocol8Language(input: {
  readonly language?: string | null;
  readonly title?: string | null;
}): {
  readonly status: 'ELIGIBLE' | 'INELIGIBLE';
  readonly reason: string | null;
} {
  const lang = input.language?.trim().toLowerCase() ?? '';
  if (lang) {
    if (lang === 'en' || lang === 'eng' || lang === 'english' || /^en[-_]/.test(lang)) {
      return { status: 'ELIGIBLE', reason: null };
    }
    return {
      status: 'INELIGIBLE',
      reason: `non-English language (${lang})`,
    };
  }

  const title = input.title?.trim() ?? '';
  if (title) {
    const letters = title.match(/\p{L}/gu) ?? [];
    const nonLatin =
      title.match(
        /[\p{Script=Cyrillic}\p{Script=Arabic}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Devanagari}\p{Script=Greek}\p{Script=Hebrew}]/gu
      ) ?? [];
    if (letters.length > 0 && nonLatin.length / letters.length > 0.3) {
      return {
        status: 'INELIGIBLE',
        reason: 'non-English language (non-Latin script)',
      };
    }
  }

  return { status: 'ELIGIBLE', reason: null };
}

export function evaluateProtocol8Filter(meta: SecondSourceMetadata): {
  readonly eligible: boolean;
  readonly removalKind: 'DOC_TYPE' | 'LANGUAGE' | null;
  readonly reason: string | null;
  readonly normalizedDocumentType: string;
} {
  const docClass = classifyProtocol8DocumentType({
    crossrefType: meta.crossrefType,
    s2PublicationTypes: meta.s2PublicationTypes,
  });
  if (docClass.status === 'INELIGIBLE') {
    return {
      eligible: false,
      removalKind: 'DOC_TYPE',
      reason: docClass.reason,
      normalizedDocumentType: docClass.normalizedType,
    };
  }

  const langClass = classifyProtocol8Language({
    language: meta.language,
    title: meta.title,
  });
  if (langClass.status === 'INELIGIBLE') {
    return {
      eligible: false,
      removalKind: 'LANGUAGE',
      reason: langClass.reason,
      normalizedDocumentType: docClass.normalizedType,
    };
  }

  return {
    eligible: true,
    removalKind: null,
    reason: null,
    normalizedDocumentType: docClass.normalizedType,
  };
}

export function formatProtocol8AutomationReason(
  docTypeRemoved: number,
  languageRemoved: number
): string {
  if (docTypeRemoved > 0 && languageRemoved > 0) {
    return 'Protocol §8 filter: ineligible document type and non-English language';
  }
  if (docTypeRemoved > 0) {
    return 'Protocol §8 filter: ineligible document type';
  }
  if (languageRemoved > 0) {
    return 'Protocol §8 filter: non-English language';
  }
  return '';
}
