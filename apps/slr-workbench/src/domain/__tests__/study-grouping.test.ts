import { describe, expect, it } from 'vitest';
import {
  isPrimaryStudyReport,
  validateStudyCompanionLink,
} from '../identification/study-grouping';
import type { CanonicalRecord } from '../identification/types';

describe('domain/identification/study-grouping', () => {
  const baseCompanion: CanonicalRecord = {
    id: 'rec-companion',
    projectId: 'p-1',
    canonicalIntoId: null,
    primaryStudyRecordId: null,
    title: 'Companion Paper',
    titleNorm: 'companion paper',
    abstract: 'Abstract companion',
    authors: 'Smith et al.',
    year: 2024,
    doi: '10.1000/companion',
    doiNorm: '10.1000/companion',
    authorKeywords: '',
    indexTerms: '',
    venue: 'Conf 2024',
    documentType: 'conference',
    dbRecordId: null,
    citationCount: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };

  const basePrimary: CanonicalRecord = {
    id: 'rec-primary',
    projectId: 'p-1',
    canonicalIntoId: null,
    primaryStudyRecordId: null,
    title: 'Primary Study Paper',
    titleNorm: 'primary study paper',
    abstract: 'Abstract primary',
    authors: 'Smith et al.',
    year: 2025,
    doi: '10.1000/primary',
    doiNorm: '10.1000/primary',
    authorKeywords: '',
    indexTerms: '',
    venue: 'Journal 2025',
    documentType: 'journal',
    dbRecordId: null,
    citationCount: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };

  it('rejects when companion or primary record is missing', () => {
    const res1 = validateStudyCompanionLink({
      companionRecord: null,
      primaryRecord: basePrimary,
    });
    expect(res1.ok).toBe(false);
    if (!res1.ok) expect(res1.error).toContain('must be provided');

    const res2 = validateStudyCompanionLink({
      companionRecord: baseCompanion,
      primaryRecord: null,
    });
    expect(res2.ok).toBe(false);
    if (!res2.ok) expect(res2.error).toContain('must be provided');
  });

  it('rejects self-link', () => {
    const res = validateStudyCompanionLink({
      companionRecord: basePrimary,
      primaryRecord: basePrimary,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toBe('Cannot link a study to itself.');
  });

  it('rejects cross-project records', () => {
    const res = validateStudyCompanionLink({
      companionRecord: { ...baseCompanion, projectId: 'p-2' },
      primaryRecord: basePrimary,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain('same project');
  });

  it('rejects non-canonical records', () => {
    const res1 = validateStudyCompanionLink({
      companionRecord: { ...baseCompanion, canonicalIntoId: 'rec-other' },
      primaryRecord: basePrimary,
    });
    expect(res1.ok).toBe(false);
    if (!res1.ok) expect(res1.error).toContain('Only canonical records');

    const res2 = validateStudyCompanionLink({
      companionRecord: baseCompanion,
      primaryRecord: { ...basePrimary, canonicalIntoId: 'rec-other' },
    });
    expect(res2.ok).toBe(false);
    if (!res2.ok) expect(res2.error).toContain('Only canonical records');
  });

  it('rejects chaining when target primary is already a companion', () => {
    const res = validateStudyCompanionLink({
      companionRecord: baseCompanion,
      primaryRecord: { ...basePrimary, primaryStudyRecordId: 'rec-top' },
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain('Chaining is not permitted');
  });

  it('rejects linking a record that already has companions pointing to it', () => {
    const res = validateStudyCompanionLink({
      companionRecord: baseCompanion,
      primaryRecord: basePrimary,
      existingCompanionIdsOfRecord: ['rec-child-1'],
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain('already has companion reports linked');
  });

  it('rejects unless companion has human Stage 2 INCLUDE decision', () => {
    const res1 = validateStudyCompanionLink({
      companionRecord: baseCompanion,
      primaryRecord: basePrimary,
      companionHumanS2: null,
      primaryHumanS2: { decision: 'INCLUDE' },
    });
    expect(res1.ok).toBe(false);
    if (!res1.ok) expect(res1.error).toContain('Companion report must have a confirmed human Stage 2 INCLUDE');

    const res2 = validateStudyCompanionLink({
      companionRecord: baseCompanion,
      primaryRecord: basePrimary,
      companionHumanS2: { decision: 'EXCLUDE' },
      primaryHumanS2: { decision: 'INCLUDE' },
    });
    expect(res2.ok).toBe(false);
    if (!res2.ok) expect(res2.error).toContain('Companion report must have a confirmed human Stage 2 INCLUDE');
  });

  it('rejects unless primary has human Stage 2 INCLUDE decision', () => {
    const res1 = validateStudyCompanionLink({
      companionRecord: baseCompanion,
      primaryRecord: basePrimary,
      companionHumanS2: { decision: 'INCLUDE' },
      primaryHumanS2: null,
    });
    expect(res1.ok).toBe(false);
    if (!res1.ok) expect(res1.error).toContain('Primary study report must have a confirmed human Stage 2 INCLUDE');

    const res2 = validateStudyCompanionLink({
      companionRecord: baseCompanion,
      primaryRecord: basePrimary,
      companionHumanS2: { decision: 'INCLUDE' },
      primaryHumanS2: { decision: 'EXCLUDE' },
    });
    expect(res2.ok).toBe(false);
    if (!res2.ok) expect(res2.error).toContain('Primary study report must have a confirmed human Stage 2 INCLUDE');
  });

  it('rejects if companion is in locked pilot sample', () => {
    const res = validateStudyCompanionLink({
      companionRecord: baseCompanion,
      primaryRecord: basePrimary,
      companionHumanS2: { decision: 'INCLUDE' },
      primaryHumanS2: { decision: 'INCLUDE' },
      isPilotLocked: true,
      isCompanionInPilot: true,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('CONFLICT');
      expect(res.error).toContain('locked Stage 3/4 pilot sample');
    }
  });

  it('allows linking when all conditions are satisfied (even if in pilot before lock)', () => {
    const res = validateStudyCompanionLink({
      companionRecord: baseCompanion,
      primaryRecord: basePrimary,
      companionHumanS2: { decision: 'INCLUDE' },
      primaryHumanS2: { decision: 'INCLUDE' },
      isPilotLocked: false,
      isCompanionInPilot: true,
    });
    expect(res.ok).toBe(true);
  });

  it('tests isPrimaryStudyReport helper', () => {
    expect(isPrimaryStudyReport({ primaryStudyRecordId: null })).toBe(true);
    expect(isPrimaryStudyReport({ primaryStudyRecordId: undefined })).toBe(true);
    expect(isPrimaryStudyReport({ primaryStudyRecordId: 'rec-primary' })).toBe(false);
  });
});
