import { describe, expect, it } from 'vitest';
import { computePrisma2020Flow } from '../reporting/prisma-flow';
import { mapNotRetrievedReasons } from '../reporting/prisma-helpers';
import { renderPrisma2020Svg } from '../reporting/prisma-svg';
import { deriveScreeningFinalStatus } from '../reporting/replication-bundle';

describe('domain/reporting branch coverage & edge cases', () => {
  it('flags multiple protocol versions in reconciliation line', () => {
    const metrics = computePrisma2020Flow({
      databaseSearches: [],
      databaseRecordsIdentified: 1,
      databaseDuplicatesRemoved: 0,
      otherMethodsRecordsIdentified: 0,
      otherMethodsDuplicatesRemoved: 0,
      stage1Decisions: [{ recordId: 'r1', decision: 'INCLUDE' }],
      retrievalEvents: [{ recordId: 'r1', retrieved: true }],
      stage2Decisions: [{ recordId: 'r1', decision: 'INCLUDE' }],
      stage3Decisions: [{ recordId: 'r1', qaBand: 'HIGH' }],
      finalIncludedRecordIds: new Set(['r1']),
      codedRecordIds: new Set(['r1']),
      hasMultipleProtocolVersions: true,
    });
    expect(metrics.reconciliation.status).toBe(
      'Discrepancy: runs refer to multiple protocol versions'
    );
    expect(metrics.reconciliation.isConsistent).toBe(false);
  });

  it('reports no frozen protocol version when review is in progress or awaiting', () => {
    const metrics = computePrisma2020Flow({
      databaseSearches: [],
      databaseRecordsIdentified: 1,
      databaseDuplicatesRemoved: 0,
      otherMethodsRecordsIdentified: 0,
      otherMethodsDuplicatesRemoved: 0,
      stage1Decisions: [{ recordId: 'r1', decision: null }],
      retrievalEvents: [],
      stage2Decisions: [],
      stage3Decisions: [],
      finalIncludedRecordIds: new Set(),
      codedRecordIds: new Set(),
      hasNoFrozenProtocolVersion: true,
    });
    expect(metrics.reconciliation.status).toBe(
      'Incomplete (1 awaiting) · No frozen protocol version'
    );
  });

  it('renders other methods stage 1 exclusions in SVG', () => {
    const metrics = computePrisma2020Flow({
      databaseSearches: [],
      databaseRecordsIdentified: 10,
      databaseDuplicatesRemoved: 0,
      otherMethodsRecordsIdentified: 5,
      otherMethodsDuplicatesRemoved: 0,
      stage1Decisions: [
        { recordId: 'om1', decision: 'EXCLUDE', primaryReason: 'EC-1', isOtherMethods: true },
      ],
      retrievalEvents: [],
      stage2Decisions: [],
      stage3Decisions: [],
      finalIncludedRecordIds: new Set(),
      codedRecordIds: new Set(),
    });
    const svg = renderPrisma2020Svg({
      ...metrics,
      otherStage1Excluded: 1,
      otherStage1ExclusionReasons: [{ code: 'EC-1', count: 1, label: 'Publication type' }],
      databaseAutomationBreakdown: [
        { name: 'Year filter', count: 5, armBreakdown: 'Arm A (3), Arm B (2)' },
        { name: 'Language filter', count: 2 },
      ],
    });
    expect(svg).toContain('Stage 1 excluded: n = 1');
    expect(svg).toContain('• Publication type (n = 1)');
    expect(svg).toContain('Year filter: 5 = Arm A (3), Arm B (2)');
  });

  it('maps unspecified retrieval reasons to No reason recorded when empty or missing', () => {
    const unspec = mapNotRetrievedReasons([{ reason: '' }, { reason: undefined }]);
    expect(unspec).toEqual([{ reason: 'No reason recorded', count: 2 }]);
  });

  it('derives AWAITING_STAGE_2 when retrieved but stage 2 has no decision', () => {
    const status = deriveScreeningFinalStatus({
      stage1Decision: 'INCLUDE',
      retrievalStatus: 'RETRIEVED',
      notRetrievedReason: null,
      stage2Decision: null,
    });
    expect(status.code).toBe('AWAITING_STAGE_2');
    expect(status.label).toBe('Awaiting (Stage 2 assessment)');
  });

  it('reports Consistent (No frozen protocol version) when completed without frozen protocol', () => {
    const metrics = computePrisma2020Flow({
      databaseSearches: [],
      databaseRecordsIdentified: 1,
      databaseDuplicatesRemoved: 0,
      otherMethodsRecordsIdentified: 0,
      otherMethodsDuplicatesRemoved: 0,
      stage1Decisions: [{ recordId: 'r1', decision: 'INCLUDE' }],
      retrievalEvents: [{ recordId: 'r1', retrieved: true }],
      stage2Decisions: [{ recordId: 'r1', decision: 'INCLUDE' }],
      stage3Decisions: [{ recordId: 'r1', qaBand: 'HIGH' }],
      finalIncludedRecordIds: new Set(['r1']),
      codedRecordIds: new Set(['r1']),
      hasNoFrozenProtocolVersion: true,
    });
    expect(metrics.reconciliation.status).toBe(
      'Consistent (No frozen protocol version)'
    );
    expect(metrics.reconciliation.isConsistent).toBe(true);
  });
});
