import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import { StatusBadge } from '@/ui/primitives/StatusBadge';
import { ReviewDecisionBar } from '@/ui/screens/screening/ReviewDecisionBar';
import { ReviewStage1CriteriaSection } from '@/ui/screens/screening/ReviewStage1CriteriaSection';
import { ReviewStage2CriteriaSection } from '@/ui/screens/screening/ReviewStage2CriteriaSection';
import { ReviewStage3AssessmentSection } from '@/ui/screens/screening/ReviewStage3AssessmentSection';
import { ReviewQueuePanel } from '@/ui/screens/screening/ReviewQueuePanel';
import { ProjectListTable } from '@/ui/screens/projects/ProjectListTable';
import { RecordDetailPane } from '@/ui/screens/identification/RecordDetailPane';
import { CandidateComparisonPane } from '@/ui/screens/identification/CandidateComparisonPane';
import { CodingFieldsPane } from '@/ui/screens/coding/CodingFieldsPane';
import { ValidationBlindReaderPane } from '@/ui/screens/ValidationBlindReaderPane';
import type { EligibilityCriterion } from '@/domain/protocol/protocol-version';
import type { StageResult } from '@/domain/screening/types';
import type {
  ProtocolVersionUiDto,
  ReviewQueueItemUiDto,
  RecordDetailUiDto,
  DuplicateCandidateUiDto,
} from '@/ui/types';
import type { CodingWorkbenchItem } from '@/ui/screens/coding/types';
import type { UiSampleMemberReviewItem } from '@/ui/validation-types';
import {
  extractRenderedText,
  mockProtocol,
  mockItem,
  mockCodebook,
  mockCodingItem,
} from './fixtures/rendered-labels-fixtures';

describe('Rendered UI Enum Conformance (Carry-over rules 2 & 6)', () => {
  it('renders UI screens and components with fixture data and fails on any uppercase snake-case enum token in rendered text (allow-list: none)', () => {
    const nodes = [
      React.createElement(StatusBadge, { key: 'sb1', status: 'include', label: 'Include' }),
      React.createElement(StatusBadge, { key: 'sb2', status: 'exclude', label: 'Exclude' }),
      React.createElement(StatusBadge, { key: 'sb3', status: 'needs_review', label: 'Needs review' }),
      React.createElement(ReviewDecisionBar, {
        key: 'db1',
        draftDecision: 'INCLUDE',
        draftCodes: [],
        draftRationale: '',
        stageCodes: ['EC-1', 'EC-2', 'EC-3'],
        protocolCriteria: mockProtocol.criteria as unknown as EligibilityCriterion[],
        busy: false,
        onSelectDecision: () => {},
        onToggleCode: () => {},
        onChangeRationale: () => {},
        onSaveDecision: async () => {},
      }),
      React.createElement(ReviewStage1CriteriaSection, {
        key: 's1',
        stageResult: mockItem.status.latestStageResult as unknown as StageResult,
        activeProtocol: mockProtocol as unknown as ProtocolVersionUiDto,
        hideAiForBlindMode: false,
      }),
      React.createElement(ReviewStage2CriteriaSection, {
        key: 's2',
        stageResult: {
          ...mockItem.status.latestStageResult,
          stage: 'STAGE_2',
        } as unknown as StageResult,
        payload: {
          criteria: {
            EC1: { status: 'NOT_VIOLATED', reasoning: 'Met', quotes: [], needs_human: false },
            EC4: { status: 'NOT_VIOLATED', reasoning: 'Met', quotes: [], needs_human: false },
            EC5: { status: 'NOT_VIOLATED', reasoning: 'Met', quotes: [], needs_human: false },
            EC6: { status: 'NOT_VIOLATED', reasoning: 'Met', quotes: [], needs_human: false },
            EC7: { status: 'NOT_VIOLATED', reasoning: 'Met', quotes: [], needs_human: false },
            EC8: { status: 'NOT_VIOLATED', reasoning: 'Met', quotes: [], needs_human: false },
            EC9: { status: 'NOT_VIOLATED', reasoning: 'Met', quotes: [], needs_human: false },
          },
          twin_label: 'DT_FUNCTIONAL',
          hil: false,
        },
        activeProtocol: mockProtocol as unknown as ProtocolVersionUiDto,
        hideAiForBlindMode: false,
      }),
      React.createElement(ReviewStage3AssessmentSection, {
        key: 's3',
        stageResult: {
          ...mockItem.status.latestStageResult,
          stage: 'STAGE_3',
          qaTotal: 7.5,
          qaBand: 'HIGH',
          payload: {
            items: {
              QA1: { score: '1.0', reasoning: 'Clear', quotes: [] },
              QA2: { score: '1.0', reasoning: 'Clear', quotes: [] },
              QA3: { score: '1.0', reasoning: 'Clear', quotes: [] },
              QA4: { score: '1.0', reasoning: 'Clear', quotes: [] },
              QA5: { score: '1.0', reasoning: 'Clear', quotes: [] },
              QA6: { score: '1.0', reasoning: 'Clear', quotes: [] },
              QA7: { score: '0.5', reasoning: 'Moderate', quotes: [] },
              QA8: { score: '1.0', reasoning: 'Clear', quotes: [] },
            },
          },
        } as unknown as StageResult,
        hideAiForBlindMode: false,
        draftQaScores: {
          QA1: '1.0', QA2: '1.0', QA3: '1.0', QA4: '1.0',
          QA5: '1.0', QA6: '1.0', QA7: '0.5', QA8: '1.0',
        },
        activeProtocol: mockProtocol as unknown as ProtocolVersionUiDto,
        onSetQaItemScore: () => {},
      }),
      React.createElement(ReviewQueuePanel, {
        key: 'qp1',
        items: [mockItem as unknown as ReviewQueueItemUiDto],
        currentIndex: 0,
        stage: 'STAGE_1',
        filter: 'ALL_SCREENED',
        subFilter: null,
        sort: 'NEEDS_HUMAN_FIRST',
        query: '',
        onSelectIndex: () => {},
        onMoveSelection: () => {},
        onFilterChange: () => {},
        onSubFilterChange: () => {},
        onSortChange: () => {},
        onQueryChange: () => {},
        onSearchSubmit: () => {},
      }),
      React.createElement(ProjectListTable, {
        key: 'plt1',
        projects: [{ id: 'proj-1', name: 'M4 Study', description: 'Test project', createdAt: '2026-10-19T00:00:00Z', updatedAt: '2026-10-19T00:00:00Z' }],
        activeProjectId: 'proj-1',
        onSelectProject: () => {},
        onOpenCreate: () => {},
        onStartRename: () => {},
        onStartDelete: () => {},
      }),
      React.createElement(RecordDetailPane, {
        key: 'rdp1',
        detail: {
          record: mockItem.record,
          provenance: {
            recordId: mockItem.record.id,
            firstPrimaryPrismaColumn: 'PREV_STUDIES',
            sourcesCount: 1,
            foundInDbs: ['Scopus'],
            searchArms: ['S1'],
          },
          tags: ['benchmark'],
          dedupeDecisions: [],
          referenceDecisions: [
            {
              id: 'ref-1',
              recordId: mockItem.record.id,
              sourceLabel: 'v1_ai',
              stage: 'STAGE_1_TA',
              decision: 'INCLUDE',
              exclusionCode: null,
              notes: 'Prior inclusion',
            },
            {
              id: 'ref-2',
              recordId: mockItem.record.id,
              sourceLabel: 'v1_ai',
              stage: 'STAGE_3',
              decision: 'PASS',
              exclusionCode: null,
              notes: 'Prior pass',
            },
          ],
          sourceTrace: [
            {
              recordSource: { id: 'rs-1', projectId: 'proj-1', batchId: 'b-1', sourceRowId: 'sr-1', recordId: mockItem.record.id, status: 'PRIMARY', matchedBy: 'PRIMARY', createdAt: '2026-10-19T00:00:00Z' },
              sourceRow: { rowIndex: 1 },
              batch: { fileName: 'search.bib' },
              search: { sourceDb: 'Scopus', searchArm: 'S1' },
            },
          ],
        } as unknown as RecordDetailUiDto,
        busy: false,
        onToggleBenchmarkTag: async () => {},
      }),
      React.createElement(CandidateComparisonPane, {
        key: 'ccp1',
        candidate: {
          recordA: mockItem.record,
          recordB: {
            ...mockItem.record,
            id: '01JRECORD00000002XYZ00',
            title: 'Edge Digital Twin for Autonomous Greenhouse Microclimate Control',
          },
          similarityScore: 0.92,
          provenanceA: {
            recordId: mockItem.record.id,
            firstPrimaryPrismaColumn: 'PREV_STUDIES',
            sourcesCount: 1,
            foundInDbs: ['Scopus'],
            searchArms: ['S1'],
          },
          provenanceB: {
            recordId: '01JRECORD00000002XYZ00',
            firstPrimaryPrismaColumn: 'PREV_STUDIES',
            sourcesCount: 1,
            foundInDbs: ['IEEE Xplore'],
            searchArms: ['S2'],
          },
        } as unknown as DuplicateCandidateUiDto,
      }),
      React.createElement(CodingFieldsPane, {
        key: 'cfp1',
        item: mockCodingItem as unknown as CodingWorkbenchItem,
        codebook: mockCodebook,
        hideAiForBlindMode: false,
        onSaveReview: () => {},
        onOpenAmend: () => {},
        isSaving: false,
      }),
      React.createElement(ValidationBlindReaderPane, {
        key: 'vbp1',
        activeItem: {
          sampleOrder: 1,
          recordId: mockItem.record.id,
          title: mockItem.record.title,
          authors: mockItem.record.authors,
          year: mockItem.record.year,
          venue: mockItem.record.venue,
          doi: mockItem.record.doi,
          abstract: mockItem.record.abstract,
          authorKeywords: mockItem.record.authorKeywords,
          indexTerms: mockItem.record.indexTerms,
          aiDecisionRevealed: 'INCLUDE',
          aiPrimaryCodeRevealed: 'NONE',
          blindDecision: 'INCLUDE',
          blindPrimaryCode: 'NONE',
          blindAllCodes: [],
          blindRationale: 'Met',
        } as unknown as UiSampleMemberReviewItem,
        activeIndex: 0,
        totalItems: 1,
        allowedCodes: ['EC-1', 'EC-2', 'EC-3'],
        criteria: mockProtocol.criteria as unknown as EligibilityCriterion[],
        decision: 'INCLUDE',
        codes: [],
        rationale: '',
        busy: false,
        onPrev: () => {},
        onNext: () => {},
        onChangeDecision: () => {},
        onToggleCode: () => {},
        onChangeRationale: () => {},
        onSaveBlind: () => {},
      }),
    ];

    const rawUpperSnakePattern = /\b[A-Z][A-Z0-9]+_[A-Z0-9_]+\b/g;
    const rawLowerSnakePattern = /\b[a-z]+_[a-z_]+\b/g;
    const violations: Array<{ index: number; matches: string[]; snippet: string }> = [];

    for (let i = 0; i < nodes.length; i++) {
      const html = renderToString(nodes[i]);
      const text = extractRenderedText(html);
      const upperMatches = [...text.matchAll(rawUpperSnakePattern)].map((m) => m[0]);
      const lowerMatches = [...text.matchAll(rawLowerSnakePattern)].map((m) => m[0]);
      const matches = [...upperMatches, ...lowerMatches];
      if (matches.length > 0) {
        violations.push({
          index: i,
          matches,
          snippet: text.slice(0, 200),
        });
      }
    }

    expect(
      violations,
      `Found raw snake-case enum codes in rendered component text: ${JSON.stringify(violations, null, 2)}`
    ).toEqual([]);
  });
});
