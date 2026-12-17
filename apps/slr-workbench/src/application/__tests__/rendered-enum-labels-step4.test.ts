import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import { ProtocolCriteriaTab } from '@/ui/screens/protocol/ProtocolCriteriaTab';
import { ProtocolVersionsTab } from '@/ui/screens/protocol/ProtocolVersionsTab';
import { SearchLogTab } from '@/ui/screens/identification/SearchLogTab';
import { PrismaIdentificationPanel } from '@/ui/screens/identification/PrismaIdentificationPanel';
import { RunDetailPane } from '@/ui/screens/screening/RunDetailPane';
import { ExclusionBreakdownPanel } from '@/ui/screens/reports/ExclusionBreakdownPanel';
import { PrismaFlowPanel } from '@/ui/screens/reports/PrismaFlowPanel';
import { ExportCenterPanel } from '@/ui/screens/reports/ExportCenterPanel';
import { VaultSettingsPanel } from '@/ui/shell/VaultSettingsPanel';
import { SnowballSeedSelector } from '@/ui/screens/snowball/SnowballSeedSelector';
import { extractRenderedText, mockProtocol } from './fixtures/rendered-labels-fixtures';
import {
  mockPrismaMetrics,
  mockRun,
  mockVault,
  mockSearchEntry,
  mockImportBatch,
  mockPrismaReport,
} from './fixtures/rendered-labels-step4-fixtures';
import type { EligibilityCriterion, ProtocolComponentHashes } from '@/domain/protocol/protocol-version';
import type { ProtocolVersionUiDto } from '@/ui/types';

const mockHashes: ProtocolComponentHashes = {
  overallSha256: 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2',
  criteriaSha256: 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2',
  codebookSha256: 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2',
  renderedCodebookSha256: 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2',
  qaThresholdsSha256: 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2',
  stage1SystemSha256: 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2',
  stage1UserSha256: 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2',
  stage1SchemaSha256: 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2',
  stage2SystemSha256: 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2',
  stage2UserSha256: 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2',
  stage2SchemaSha256: 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2',
  stage3SystemSha256: 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2',
  stage3UserSha256: 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2',
  stage3SchemaSha256: 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2',
  stage4SystemTemplateSha256: 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2',
  stage4SystemRenderedSha256: 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2',
  stage4UserSha256: 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2',
  stage4SchemaSha256: 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2',
};

describe('Rendered UI Enum Conformance - Step 4 Screens', () => {
  it('renders Step 4 screens and components and fails on any uppercase/lowercase snake-case enum token in rendered text', () => {
    const nodes = [
      React.createElement(ProtocolCriteriaTab, {
        key: 'pct1',
        isDraft: false,
        changeNote: 'Initial freeze',
        qaThresholds: { highMin: 6.0, moderateMin: 4.0 },
        criteria: mockProtocol.criteria as unknown as EligibilityCriterion[],
        componentHashes: mockHashes,
        onChangeNote: () => {},
        onChangeQaThresholds: () => {},
        onChangeCriterion: () => {},
      }),
      React.createElement(ProtocolVersionsTab, {
        key: 'pvt1',
        versions: [mockProtocol as unknown as ProtocolVersionUiDto],
        activeVersionId: mockProtocol.id,
        onSelectVersion: () => {},
        onOpenAmendmentDrawer: () => {},
      }),
      React.createElement(SearchLogTab, {
        key: 'slt1',
        searches: [mockSearchEntry],
        batches: [mockImportBatch],
        busy: false,
        onCreateSearch: async () => true,
      }),
      React.createElement(PrismaIdentificationPanel, {
        key: 'pip1',
        report: mockPrismaReport,
        projectId: 'proj-1',
      }),
      React.createElement(RunDetailPane, {
        key: 'rdp1',
        selectedRun: mockRun,
        jobs: [],
        calls: [],
        failedJobs: [],
        busy: false,
        onRederive: () => {},
        onControl: () => {},
      }),
      React.createElement(ExclusionBreakdownPanel, {
        key: 'ebp1',
        metrics: mockPrismaMetrics,
      }),
      React.createElement(PrismaFlowPanel, {
        key: 'pfp1',
        metrics: mockPrismaMetrics,
        svg: '<svg><text>PRISMA 2020 Flow</text></svg>',
      }),
      React.createElement(ExportCenterPanel, {
        key: 'ecp1',
        exportCounts: null,
        onExportType: () => {},
        onDownloadSvg: () => {},
      }),
      React.createElement(VaultSettingsPanel, {
        key: 'vsp1',
        vault: mockVault as unknown as React.ComponentProps<typeof VaultSettingsPanel>['vault'],
        onVaultUpdated: () => {},
      }),
      React.createElement(SnowballSeedSelector, {
        key: 'sss1',
        seeds: [
          {
            recordId: 'rec-1',
            title: 'Edge Digital Twin for Smart Agriculture',
            authors: 'Smith, J.',
            year: 2026,
            doi: '10.1109/M8.001',
            isBenchmark: false,
            decision: 'INCLUDE',
            backwardCount: 10,
            forwardCount: 5,
            totalCitationsFound: 15,
            backwardImportDate: null,
            forwardImportDate: null,
            isChased: false,
          },
        ],
        selectedSeedId: 'rec-1',
        onSelectSeed: () => {},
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
      `Found raw snake-case enum codes in Step 4 rendered components: ${JSON.stringify(violations, null, 2)}`
    ).toEqual([]);
  });
});
