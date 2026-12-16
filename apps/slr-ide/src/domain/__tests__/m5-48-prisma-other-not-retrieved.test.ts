import { describe, expect, it } from 'vitest';
import { computePrisma2020Flow } from '../reporting/prisma-flow';
import {
  buildMethodsLogPrismaSummary,
  compareNotRetrievedReasonLabels,
  computeNotRetrievedReasonsDiff,
  hasPrismaReconciliationDiscrepancy,
  isAwaitingRetrievalEvent,
  isNotRetrievedEvent,
  mapNotRetrievedReasons,
  NO_REASON_RECORDED_LABEL,
  normalizeNotRetrievedReasonLabel,
} from '../reporting/prisma-not-retrieved';
import { renderPrisma2020Svg } from '../reporting/prisma-svg';
import { generateMethodsLogJson } from '../reporting/replication-bundle';

describe('M5.48 PRISMA other-methods not-retrieved breakdown by reason', () => {
  it('normalizes and orders not-retrieved reasons canonically across arms, keeping No reason recorded last', () => {
    expect(normalizeNotRetrievedReasonLabel('NO_ACCESS')).toBe('Paywalled');
    expect(normalizeNotRetrievedReasonLabel('paywalled')).toBe('Paywalled');
    expect(normalizeNotRetrievedReasonLabel('  UNLOCATABLE ')).toBe('UNLOCATABLE');
    expect(normalizeNotRetrievedReasonLabel('')).toBe(NO_REASON_RECORDED_LABEL);
    expect(normalizeNotRetrievedReasonLabel(null)).toBe(NO_REASON_RECORDED_LABEL);

    expect(compareNotRetrievedReasonLabels('Paywalled', 'Paywalled')).toBe(0);
    expect(compareNotRetrievedReasonLabels(NO_REASON_RECORDED_LABEL, 'Paywalled')).toBe(1);
    expect(compareNotRetrievedReasonLabels('Paywalled', NO_REASON_RECORDED_LABEL)).toBe(-1);
    expect(compareNotRetrievedReasonLabels('UNLOCATABLE', 'BROKEN_DOI')).toBeLessThan(0);
    expect(compareNotRetrievedReasonLabels('Paywalled', 'CUSTOM_ALPHA')).toBeLessThan(0);
    expect(compareNotRetrievedReasonLabels('CUSTOM_ALPHA', 'OTHER')).toBeGreaterThan(0);
    expect(compareNotRetrievedReasonLabels('CUSTOM_A', 'CUSTOM_B')).toBeLessThan(0);

    const mapped = mapNotRetrievedReasons([
      { reason: 'CUSTOM_Z' },
      { reason: '' },
      { reason: 'BROKEN_DOI' },
      { reason: 'OTHER' },
      { reason: 'RETRACTED' },
      { reason: 'UNLOCATABLE' },
      { reason: 'NO_ACCESS' },
      { reason: 'PAYWALLED' },
      { reason: 'CUSTOM_A' },
    ]);
    expect(mapped).toEqual([
      { reason: 'Paywalled', count: 2 },
      { reason: 'UNLOCATABLE', count: 1 },
      { reason: 'RETRACTED', count: 1 },
      { reason: 'BROKEN_DOI', count: 1 },
      { reason: 'OTHER', count: 1 },
      { reason: 'CUSTOM_A', count: 1 },
      { reason: 'CUSTOM_Z', count: 1 },
      { reason: NO_REASON_RECORDED_LABEL, count: 1 },
    ]);
  });

  it('classifies pending=false no-reason retrieval events as not retrieved and preserves awaiting semantics', () => {
    expect(isNotRetrievedEvent({ retrieved: true, pending: false })).toBe(false);
    expect(isNotRetrievedEvent({ retrieved: false, pending: false, reason: null })).toBe(true);
    expect(isNotRetrievedEvent({ retrieved: false, reason: 'RETRACTED' })).toBe(true);
    expect(isNotRetrievedEvent({ retrieved: false })).toBe(false);

    expect(isAwaitingRetrievalEvent({ retrieved: false, pending: true })).toBe(true);
    expect(isAwaitingRetrievalEvent({ retrieved: false })).toBe(true);
    expect(isAwaitingRetrievalEvent({ retrieved: false, pending: false, reason: null })).toBe(false);
    expect(isAwaitingRetrievalEvent({ retrieved: true })).toBe(false);
  });

  it('computes identical per-arm breakdowns, verifies reason-sum reconciliation, and renders SVG bullets', () => {
    const metrics = computePrisma2020Flow({
      projectName: 'M5.48 Domain Fixture',
      databaseSearches: [{ sourceDb: 'Scopus', hitsReported: 6, rowsImported: 6 }],
      databaseRecordsIdentified: 6,
      databaseDuplicatesRemoved: 0,
      otherMethodsRecordsIdentified: 7,
      otherMethodsDuplicatesRemoved: 0,
      stage1Decisions: [
        ...Array.from({ length: 6 }, (_, i) => ({ recordId: `db-${i}`, decision: 'INCLUDE' as const })),
        ...Array.from({ length: 7 }, (_, i) => ({ recordId: `om-${i}`, decision: 'INCLUDE' as const, isOtherMethods: true })),
      ],
      retrievalEvents: [
        { recordId: 'db-0', retrieved: true },
        { recordId: 'db-1', retrieved: false, pending: false, reason: 'BROKEN_DOI' },
        { recordId: 'db-2', retrieved: false, pending: false, reason: 'NO_ACCESS' },
        { recordId: 'db-3', retrieved: false, pending: false, reason: 'RETRACTED' },
        { recordId: 'db-4', retrieved: false, pending: false, reason: 'UNLOCATABLE' },
        { recordId: 'db-5', retrieved: false, pending: false, reason: null },
        { recordId: 'om-0', retrieved: true, isOtherMethods: true },
        { recordId: 'om-1', retrieved: false, pending: false, reason: 'OTHER', isOtherMethods: true },
        { recordId: 'om-2', retrieved: false, pending: false, reason: 'BROKEN_DOI', isOtherMethods: true },
        { recordId: 'om-3', retrieved: false, pending: false, reason: 'UNLOCATABLE', isOtherMethods: true },
        { recordId: 'om-4', retrieved: false, pending: false, reason: 'NO_ACCESS', isOtherMethods: true },
        { recordId: 'om-5', retrieved: false, pending: false, reason: 'PAYWALLED', isOtherMethods: true },
        { recordId: 'om-6', retrieved: false, pending: false, reason: '', isOtherMethods: true },
      ],
      stage2Decisions: [
        { recordId: 'db-0', decision: 'INCLUDE' },
        { recordId: 'om-0', decision: 'INCLUDE', isOtherMethods: true },
      ],
      stage3Decisions: [],
      finalIncludedRecordIds: new Set(['db-0', 'om-0']),
      codedRecordIds: new Set(['db-0', 'om-0']),
    });

    expect(metrics.fulltextReportsNotRetrieved).toBe(5);
    expect(metrics.fulltextNotRetrievedReasons).toEqual([
      { reason: 'Paywalled', count: 1 },
      { reason: 'UNLOCATABLE', count: 1 },
      { reason: 'RETRACTED', count: 1 },
      { reason: 'BROKEN_DOI', count: 1 },
      { reason: NO_REASON_RECORDED_LABEL, count: 1 },
    ]);

    expect(metrics.otherMethodsReportsNotRetrieved).toBe(6);
    expect(metrics.otherMethodsNotRetrievedReasons).toEqual([
      { reason: 'Paywalled', count: 2 },
      { reason: 'UNLOCATABLE', count: 1 },
      { reason: 'BROKEN_DOI', count: 1 },
      { reason: 'OTHER', count: 1 },
      { reason: NO_REASON_RECORDED_LABEL, count: 1 },
    ]);
    expect(metrics.reconciliation.isConsistent).toBe(true);
    expect(metrics.reconciliation.status).toBe('Consistent');
    expect(metrics.reconciliation.notRetrievedReasonsDiff).toBe(0);
    expect(metrics.reconciliation.otherNotRetrievedReasonsDiff).toBe(0);

    const svg = renderPrisma2020Svg({
      ...metrics,
      fulltextNotRetrievedReasons: [...metrics.fulltextNotRetrievedReasons, { reason: 'ZERO_DB', count: 0 }],
      otherMethodsNotRetrievedReasons: [...(metrics.otherMethodsNotRetrievedReasons ?? []), { reason: 'ZERO_OM', count: 0 }],
    });
    expect(svg).toContain('Reports not retrieved: n = 6');
    expect(svg).toContain('• Paywalled (n = 2)');
    expect(svg).toContain('• UNLOCATABLE (n = 1)');
    expect(svg).toContain('• BROKEN_DOI (n = 1)');
    expect(svg).toContain('• OTHER (n = 1)');
    expect(svg).toContain('• No reason recorded (n = 1)');
    expect(svg).not.toContain('ZERO_DB');
    expect(svg).not.toContain('ZERO_OM');
    expect(svg).not.toContain('Reconciliation');

    const svgNoOtherReasons = renderPrisma2020Svg({ ...metrics, otherMethodsNotRetrievedReasons: undefined });
    expect(svgNoOtherReasons).toContain('Reports not retrieved: n = 6');

    const prismaSummary = buildMethodsLogPrismaSummary({
      ...metrics,
      otherMethodsNotRetrievedReasons: undefined,
    });
    expect(prismaSummary.otherMethods.notRetrievedReasons).toEqual([]);

    const methodsJson = JSON.parse(
      generateMethodsLogJson([], undefined, undefined, null, buildMethodsLogPrismaSummary(metrics))
    );
    expect(methodsJson.prismaFlow.otherMethods.reportsNotRetrieved).toBe(6);
    expect(methodsJson.prismaFlow.otherMethods.notRetrievedReasons).toEqual(metrics.otherMethodsNotRetrievedReasons);
    expect(methodsJson.prismaFlow.reconciliation.otherNotRetrievedReasonsDiff).toBe(0);
  });

  it('detects not-retrieved reason sum discrepancies and all reconciliation diff branches', () => {
    expect(computeNotRetrievedReasonsDiff(5, [{ reason: 'Paywalled', count: 3 }])).toBe(2);
    const base = {
      databaseScreeningDiff: 0,
      retrievalDiff: 0,
      eligibilityDiff: 0,
      notRetrievedReasonsDiff: 0,
      otherIdentificationDiff: 0,
      otherScreeningDiff: 0,
      otherRetrievalDiff: 0,
      otherNotRetrievedReasonsDiff: 0,
      otherEligibilityDiff: 0,
      includedTotalDiff: 0,
    };
    expect(hasPrismaReconciliationDiscrepancy(base)).toBe(false);
    for (const key of Object.keys(base) as Array<keyof typeof base>) {
      expect(hasPrismaReconciliationDiscrepancy({ ...base, [key]: 1 })).toBe(true);
    }
  });
});
