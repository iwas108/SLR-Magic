import { describe, expect, it } from 'vitest';
import {
  hydrateFullTextExcerpt,
  syncStage4CodingItems,
} from '@/application/use-cases/ground-truth-sync-helpers';
import { buildQuoteChecksForStageResult } from '@/application/use-cases/quote-reverification-stage-checks';
import {
  exportAuthoritativeCohort,
  validateProjectAndFrozenProtocol,
} from '@/application/use-cases/hitl-shared';

describe('Stage 14: Application Branch Coverage Helpers', () => {
  it('covers hydrateFullTextExcerpt and syncStage4CodingItems branches', () => {
    const baseDeps = { fulltext: undefined, coding: undefined } as never;
    expect(hydrateFullTextExcerpt(baseDeps, 'p1', 'r1', 'STAGE_1')).toBeUndefined();
    expect(hydrateFullTextExcerpt(baseDeps, 'p1', 'r1', 'STAGE_2')).toBeUndefined();
    expect(syncStage4CodingItems(baseDeps, 'p1', new Map(), new Map())).toBe(0);

    const depsNoFile = {
      fulltext: {
        findLatestFileByRecord: () => null,
        listFileTextsByFile: () => [],
      },
    } as never;
    expect(hydrateFullTextExcerpt(depsNoFile, 'p1', 'r1', 'STAGE_4')).toBeUndefined();

    const depsEmptyPages = {
      fulltext: {
        findLatestFileByRecord: () => ({ id: 'f1' }),
        listFileTextsByFile: () => [],
      },
    } as never;
    expect(hydrateFullTextExcerpt(depsEmptyPages, 'p1', 'r1', 'STAGE_4')).toBeUndefined();

    const depsWithPages = {
      fulltext: {
        findLatestFileByRecord: () => ({ id: 'f1' }),
        listFileTextsByFile: () => [
          { pageNumber: 1, textRaw: 'Alpha text' },
          { pageNumber: 2, textRaw: 'Beta text' },
        ],
      },
      coding: {
        listAllCurrent: () => [
          { recordId: 'r1', coderType: 'AI', codingRole: 'PRIMARY' },
          { recordId: 'missing', coderType: 'HUMAN', codingRole: 'PRIMARY' },
          { recordId: 'r1', coderType: 'HUMAN', codingRole: 'DOUBLE' },
        ],
      },
    } as never;
    const excerpt = hydrateFullTextExcerpt(depsWithPages, 'p1', 'r1', 'STAGE_4');
    expect(excerpt).toContain('[Page 1]');
    expect(excerpt).toContain('[Page 2]');

    const recordsById = new Map([
      ['r1', { title: 'Paper 1', abstract: 'Abs', year: 2025, authors: 'Smith' }],
    ]);
    const itemsByRecord = new Map();
    expect(syncStage4CodingItems(depsWithPages, 'p1', recordsById, itemsByRecord)).toBe(1);
    expect(itemsByRecord.get('r1')?.fullTextExcerpt).toContain('[Page 1]');
  });

  it('covers buildQuoteChecksForStageResult branches for STAGE_3, STAGE_4, and STAGE_2', () => {
    const pages = [{ pageNumber: 1, text: 'This study reports verbatim text in Table 1.' }];
    const fullText = '[Page 1]\nThis study reports verbatim text in Table 1.';

    expect(buildQuoteChecksForStageResult({ stage: 'STAGE_3', payloadJson: '{bad' } as never, fullText, pages)).toBeNull();
    expect(buildQuoteChecksForStageResult({ stage: 'STAGE_3', payloadJson: '{}' } as never, fullText, pages)).toBeNull();
    const s3 = buildQuoteChecksForStageResult(
      {
        stage: 'STAGE_3',
        payloadJson: JSON.stringify({
          items: {
            nullItem: null,
            q1: { score: 1, quotes: [] },
            q2: { score: 0, quotes: [] },
            q3: {
              score: 1,
              quotes: [
                { quote: 'verbatim text', location: 'p.1' },
                { quote: 'nonexistent missing quote', location: 'p.1' },
              ],
            },
          },
        }),
      } as never,
      fullText,
      pages,
    );
    expect(s3?.hasUnverifiedQuote).toBe(true);
    expect(s3?.preserveNeedsHumanTrue).toBe(true);

    expect(buildQuoteChecksForStageResult({ stage: 'STAGE_4', payloadJson: '{bad' } as never, fullText, pages)).toBeNull();
    expect(buildQuoteChecksForStageResult({ stage: 'STAGE_4', payloadJson: '{}' } as never, fullText, pages)).toBeNull();
    const s4 = buildQuoteChecksForStageResult(
      {
        stage: 'STAGE_4',
        payloadJson: JSON.stringify({
          evidence: [
            { id: 'e1', quote: 'verbatim text', location: 'p.1' },
            { id: 'e1', quote: 'missing quote', location: 'p.1' },
            { id: '', quote: 'verbatim text', location: 'p.1' },
          ],
        }),
      } as never,
      fullText,
      pages,
    );
    expect(s4?.hasUnverifiedQuote).toBe(true);
    expect(s4?.perQuoteChecks).toHaveLength(3);

    expect(buildQuoteChecksForStageResult({ stage: 'STAGE_2', payloadJson: '{bad' } as never, fullText, pages)).toBeNull();
    expect(buildQuoteChecksForStageResult({ stage: 'STAGE_2', payloadJson: '{}' } as never, fullText, pages)).toBeNull();
    const s2 = buildQuoteChecksForStageResult(
      {
        stage: 'STAGE_2',
        payloadJson: JSON.stringify({
          criteria: {
            ic1: { status: 'MET', quotes: [{ quote: 'verbatim text', location: 'p.1' }] },
          },
        }),
      } as never,
      fullText,
      pages,
    );
    expect(s2?.preserveNeedsHumanTrue).toBe(false);
  });

  it('covers validateProjectAndFrozenProtocol and exportAuthoritativeCohort precedence branches', () => {
    const missingProj = validateProjectAndFrozenProtocol(
      { projects: { findById: () => null }, protocols: { findById: () => null } } as never,
      'p1',
      'pv1',
    );
    expect(missingProj.ok).toBe(false);

    const missingProto = validateProjectAndFrozenProtocol(
      { projects: { findById: () => ({ id: 'p1' }) }, protocols: { findById: () => null } } as never,
      'p1',
      'pv1',
    );
    expect(missingProto.ok).toBe(false);

    const draftProto = validateProjectAndFrozenProtocol(
      { projects: { findById: () => ({ id: 'p1' }) }, protocols: { findById: () => ({ status: 'DRAFT' }) } } as never,
      'p1',
      'pv1',
    );
    expect(draftProto.ok).toBe(false);

    const frozenProto = validateProjectAndFrozenProtocol(
      { projects: { findById: () => ({ id: 'p1' }) }, protocols: { findById: () => ({ status: 'FROZEN' }) } } as never,
      'p1',
      'pv1',
    );
    expect(frozenProto.ok).toBe(true);

    const missingCohortProj = exportAuthoritativeCohort(
      { projects: { findById: () => null }, hitlDecisions: { listByProtocolStage: () => [] } } as never,
      { projectId: 'p1', protocolVersionId: 'pv1', stage: 1, cohortPaperIds: ['r1'] },
    );
    expect(missingCohortProj.ok).toBe(false);

    const cohortOk = exportAuthoritativeCohort(
      {
        projects: { findById: () => ({ id: 'p1' }) },
        hitlDecisions: {
          listByProtocolStage: () => [
            { id: 'hd_1', paperId: 'r1', provenanceBadge: 'HUMAN_SUPERVISED_UNANIMOUS', decision: 'INCLUDE' },
            { id: 'hd_2', paperId: 'r1', provenanceBadge: 'HUMAN_VERIFIED', decision: 'INCLUDE' },
            { id: 'hd_consensus_1', paperId: 'r1', provenanceBadge: 'HUMAN_VERIFIED', decision: 'EXCLUDE' },
            { id: 'hd_3', paperId: 'r1', provenanceBadge: 'HUMAN_VERIFIED', decision: 'INCLUDE' },
          ],
        },
      } as never,
      { projectId: 'p1', protocolVersionId: 'pv1', stage: 1, cohortPaperIds: ['r1'] },
    );
    expect(cohortOk.ok).toBe(true);
    if (!cohortOk.ok) return;
    expect(cohortOk.value.decisions[0]?.id).toBe('hd_consensus_1');
  });
});
