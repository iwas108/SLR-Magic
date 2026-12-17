import { describe, expect, it } from 'vitest';
import type { CanonicalRecord } from '@/domain/identification/types';
import type { HumanDecision, StageResult } from '@/domain/screening/types';
import {
  buildVerificationPackDecisionsSince,
  getDefaultDecisionsSinceDate,
  resolveDecisionsSinceCutoff,
} from '../verification-pack-decisions';

function makeRecord(id: string, title: string): CanonicalRecord {
  return {
    id,
    projectId: 'proj-1',
    canonicalIntoId: null,
    primaryStudyRecordId: null,
    title,
    titleNorm: title.toLowerCase(),
    authors: 'Author, A.',
    year: 2026,
    doi: null,
    doiNorm: null,
    abstract: '',
    venue: '',
    authorKeywords: '',
    indexTerms: '',
    documentType: '',
    dbRecordId: null,
    citationCount: null,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  };
}

function makeHuman(overrides: Partial<HumanDecision> & { id: string; recordId: string; createdAt: string }): HumanDecision {
  return {
    projectId: 'proj-1',
    stage: 'STAGE_2',
    mode: 'STANDARD',
    sampleId: null,
    decision: 'INCLUDE',
    primaryCode: 'NONE',
    allCodes: [],
    qaScoresJson: null,
    qaTotal: null,
    qaBand: null,
    rationale: '',
    protocolVersionId: 'pv-1',
    ...overrides,
  };
}

function makeAi(overrides: Partial<StageResult> & { id: string; recordId: string; createdAt: string }): StageResult {
  return {
    projectId: 'proj-1',
    runId: 'run-1',
    llmCallId: 'call-1',
    stage: 'STAGE_2',
    payload: {},
    derived: {},
    decision: 'INCLUDE',
    primaryCode: 'NONE',
    allCodes: [],
    qaTotal: null,
    qaBand: null,
    needsHuman: false,
    needsHumanReasons: [],
    quoteChecks: [],
    outcomeStatus: 'ASSESSED',
    errorCode: null,
    ...overrides,
  };
}

describe('verification-pack-decisions', () => {
  it('computes default 3-day UTC date across normal, month, and year boundaries', () => {
    expect(getDefaultDecisionsSinceDate('2026-11-26T17:05:13.000Z')).toBe('2026-11-23');
    expect(getDefaultDecisionsSinceDate('2026-03-02T23:59:59Z')).toBe('2026-02-27');
    expect(getDefaultDecisionsSinceDate('2026-01-02T01:00:00+02:00')).toBe('2025-12-29');
    expect(getDefaultDecisionsSinceDate('2026-01-02')).toBe('2025-12-30');
  });

  it('resolves omitted, date-only, and ISO cutoffs and rejects invalid dates', () => {
    const def = resolveDecisionsSinceCutoff('2026-11-26T17:05:13Z');
    expect(def.ok).toBe(true);
    if (def.ok) {
      expect(def.value.sinceDate).toBe('2026-11-23');
      expect(def.value.sinceIso).toBe('2026-11-23T00:00:00.000Z');
    }

    const blank = resolveDecisionsSinceCutoff('2026-11-26T17:05:13Z', '   ');
    expect(blank.ok).toBe(true);
    if (blank.ok) expect(blank.value.sinceDate).toBe('2026-11-23');

    const explicit = resolveDecisionsSinceCutoff('2026-11-26T17:05:13Z', '2026-11-20');
    expect(explicit.ok).toBe(true);
    if (explicit.ok) {
      expect(explicit.value.sinceDate).toBe('2026-11-20');
      expect(explicit.value.sinceIso).toBe('2026-11-20T00:00:00.000Z');
    }

    const isoOffset = resolveDecisionsSinceCutoff('2026-11-26T17:05:13Z', '2026-11-24T12:00:00+02:00');
    expect(isoOffset.ok).toBe(true);
    if (isoOffset.ok) {
      expect(isoOffset.value.sinceDate).toBe('2026-11-24');
      expect(isoOffset.value.sinceIso).toBe('2026-11-24T10:00:00.000Z');
    }

    expect(resolveDecisionsSinceCutoff('2026-11-26T17:05:13Z', '2026-02-30').ok).toBe(false);
    expect(resolveDecisionsSinceCutoff('2026-11-26T17:05:13Z', '2026-13-01').ok).toBe(false);
    expect(resolveDecisionsSinceCutoff('2026-11-26T17:05:13Z', 'not-a-date').ok).toBe(false);
    expect(resolveDecisionsSinceCutoff('2026-11-26T17:05:13Z', '2026-11-23T99:00:00Z').ok).toBe(false);
  });

  it('captures effective Stage 2 changes since cutoff with verbatim notes, latest-row reads, and CSV escaping', () => {
    const cutoff = resolveDecisionsSinceCutoff('2026-11-26T12:00:00Z', '2026-11-23');
    if (!cutoff.ok) throw new Error('Cutoff failed');

    const verbatimNote = 'Re-excluded after PDF check:\n"Simulation only, no MCU run" (Sec. 4).';
    const recReExcl = makeRecord('01REC_0000000A', 'Re-excluded Paper');
    const recReIncl = makeRecord('01REC_0000000B', 'Re-included Paper');
    const recReclass = makeRecord('01REC_0000000C', 'Criterion Changed Paper');
    const recAiOnly = makeRecord('01REC_0000000D', 'AI Excluded At Cutoff');
    const recUnchanged = makeRecord('01REC_0000000E', 'Confirmed Include');
    const recFlipFlop = makeRecord('01REC_0000000F', 'Reverted Back To Include');
    const recBlindIgnored = makeRecord('01REC_0000000G', 'Blind Audit Ignored');
    const recPreCutoff = makeRecord('01REC_0000000H', 'Pre-Cutoff Change');
    const recNoTimestamp = makeRecord('01REC_0000000I', 'Unscreened Record');

    const res = buildVerificationPackDecisionsSince({
      projectId: 'proj-1',
      exportedAt: '2026-11-26T12:00:00Z',
      protocolVersionId: 'pv-1',
      protocolSemver: '2.3.0',
      sinceDate: cutoff.value.sinceDate,
      sinceIso: cutoff.value.sinceIso,
      sinceMs: cutoff.value.sinceMs,
      records: [
        // 1. INCLUDE -> EXCLUDE with multiple post-cutoff edits; equal-timestamp tie picks last array item
        {
          record: recReExcl,
          stageResults: [makeAi({ id: 'sr-a', recordId: recReExcl.id, createdAt: '2026-11-10T10:00:00Z' })],
          humanDecisions: [
            makeHuman({ id: 'hd-a1', recordId: recReExcl.id, decision: 'INCLUDE', createdAt: '2026-11-15T10:00:00Z', rationale: 'Initial include' }),
            makeHuman({ id: 'hd-a2', recordId: recReExcl.id, decision: 'EXCLUDE', primaryCode: 'EC-5', allCodes: ['EC-5'], createdAt: '2026-11-25T10:00:00Z', rationale: 'Draft note' }),
            makeHuman({ id: 'hd-a3', recordId: recReExcl.id, decision: 'EXCLUDE', primaryCode: 'EC-6', allCodes: ['EC-6'], createdAt: '2026-11-25T10:00:00Z', rationale: verbatimNote }),
          ],
        },
        // 2. EXCLUDE -> INCLUDE
        {
          record: recReIncl,
          stageResults: [],
          humanDecisions: [
            makeHuman({ id: 'hd-b1', recordId: recReIncl.id, decision: 'EXCLUDE', primaryCode: 'EC-5', allCodes: ['EC-5'], createdAt: '2026-11-18T10:00:00Z', rationale: 'Old exclude' }),
            makeHuman({ id: 'hd-b2', recordId: recReIncl.id, decision: 'INCLUDE', primaryCode: 'NONE', createdAt: '2026-11-24T09:00:00Z', rationale: 'Found edge deployment in appendix' }),
          ],
        },
        // 3. EXCLUDE (EC-5) -> EXCLUDE (EC-6)
        {
          record: recReclass,
          stageResults: [],
          humanDecisions: [
            makeHuman({ id: 'hd-c1', recordId: recReclass.id, decision: 'EXCLUDE', primaryCode: 'EC-5', allCodes: ['EC-5'], createdAt: '2026-11-19T08:00:00Z', rationale: 'No twin' }),
            makeHuman({ id: 'hd-c2', recordId: recReclass.id, decision: 'EXCLUDE', primaryCode: 'EC-6', allCodes: ['EC-6'], createdAt: '2026-11-26T08:00:00Z', rationale: 'Twin present, no runtime metric' }),
          ],
        },
        // 4. First AI decision exactly at sinceIso (human_note: null)
        {
          record: recAiOnly,
          stageResults: [
            makeAi({
              id: 'sr-d', recordId: recAiOnly.id, decision: 'EXCLUDE', primaryCode: 'EC-7',
              allCodes: ['EC-7'], createdAt: '2026-11-23T00:00:00.000Z',
            }),
          ],
          humanDecisions: [],
        },
        // 5. Unchanged (AI INCLUDE confirmed by HUMAN INCLUDE; EXCLUDE same code)
        {
          record: recUnchanged,
          stageResults: [makeAi({ id: 'sr-e', recordId: recUnchanged.id, decision: 'INCLUDE', createdAt: '2026-11-10T00:00:00Z' })],
          humanDecisions: [makeHuman({ id: 'hd-e1', recordId: recUnchanged.id, decision: 'INCLUDE', createdAt: '2026-11-25T12:00:00Z', rationale: 'Confirmed' })],
        },
        // 6. Flip-flop back to pre-cutoff decision -> no net change
        {
          record: recFlipFlop,
          stageResults: [],
          humanDecisions: [
            makeHuman({ id: 'hd-f1', recordId: recFlipFlop.id, decision: 'INCLUDE', createdAt: '2026-11-20T00:00:00Z' }),
            makeHuman({ id: 'hd-f2', recordId: recFlipFlop.id, decision: 'EXCLUDE', primaryCode: 'EC-4', allCodes: ['EC-4'], createdAt: '2026-11-24T00:00:00Z' }),
            makeHuman({ id: 'hd-f3', recordId: recFlipFlop.id, decision: 'INCLUDE', createdAt: '2026-11-25T00:00:00Z' }),
          ],
        },
        // 7. Blind audit decision after cutoff ignored
        {
          record: recBlindIgnored,
          stageResults: [],
          humanDecisions: [
            makeHuman({ id: 'hd-g1', recordId: recBlindIgnored.id, decision: 'INCLUDE', createdAt: '2026-11-20T00:00:00Z' }),
            makeHuman({ id: 'hd-g2', recordId: recBlindIgnored.id, mode: 'BLIND_AUDIT', decision: 'EXCLUDE', primaryCode: 'EC-6', createdAt: '2026-11-25T00:00:00Z', rationale: 'Blind note' }),
          ],
        },
        // 8. Pre-cutoff only
        {
          record: recPreCutoff,
          stageResults: [],
          humanDecisions: [
            makeHuman({ id: 'hd-h1', recordId: recPreCutoff.id, decision: 'EXCLUDE', primaryCode: 'EC-8', allCodes: ['EC-8'], createdAt: '2026-11-22T23:59:59Z', rationale: 'Too old' }),
          ],
        },
        // 9. Unscreened
        { record: recNoTimestamp, stageResults: [], humanDecisions: [] },
      ],
    });

    expect(res.document.schema_version).toBe('m5.40.3-decisions-since-v1');
    expect(res.document.changed_count).toBe(4);
    expect(res.document.decisions.map((d) => d.record_id)).toEqual([
      recReclass.id,
      recReExcl.id,
      recReIncl.id,
      recAiOnly.id,
    ]);

    const itemReExcl = res.document.decisions[1]!;
    expect(itemReExcl).toEqual({
      record_id: recReExcl.id,
      short_id: '0000000A',
      title: 'Re-excluded Paper',
      previous_effective_decision: 'INCLUDE',
      current_effective_decision: 'EXCLUDE',
      criterion: 'EC-6',
      human_note: verbatimNote,
      timestamp: '2026-11-25T10:00:00Z',
    });

    const itemReIncl = res.document.decisions[2]!;
    expect(itemReIncl).toEqual({
      record_id: recReIncl.id,
      short_id: '0000000B',
      title: 'Re-included Paper',
      previous_effective_decision: 'EXCLUDE',
      current_effective_decision: 'INCLUDE',
      criterion: null,
      human_note: 'Found edge deployment in appendix',
      timestamp: '2026-11-24T09:00:00Z',
    });

    expect(res.document.decisions[0]!.criterion).toBe('EC-6');
    expect(res.document.decisions[3]).toMatchObject({
      previous_effective_decision: null,
      current_effective_decision: 'EXCLUDE',
      criterion: 'EC-7',
      human_note: null,
    });

    expect(res.decisionsSinceCsv.startsWith(
      'record_id,short_id,title,previous_effective_decision,current_effective_decision,criterion,human_note,timestamp\n'
    )).toBe(true);
    expect(res.decisionsSinceCsv).toContain(
      '"Re-excluded after PDF check:\n""Simulation only, no MCU run"" (Sec. 4)."'
    );
  });
});
