import { describe, expect, it } from 'vitest';
import { selectActiveProtocolVersion } from '../protocol/protocol-selection';
import {
  applyCapacityPenalty,
  applySuccessStepUp,
  computeEffectiveConcurrency,
  FLEX_PENALTY_DURATION_MS,
} from '../screening/adaptive-concurrency';
import { isRetryableErrorCode, evaluateRetryDecision } from '../screening/retry-policy';
import type { ProtocolVersion } from '../protocol/protocol-version';

function makeMockProtocol(id: string, versionNumber: number, status: 'DRAFT' | 'FROZEN' | 'SUPERSEDED'): ProtocolVersion {
  return {
    id,
    projectId: 'proj-1',
    versionNumber,
    semver: `1.${versionNumber}.0`,
    status,
    supersededAt: null,
    frozenAt: status === 'FROZEN' ? '2026-10-23T10:00:00Z' : null,
    rationale: 'Mock protocol',
    criteriaJson: '{}',
    screeningCodebookJson: '{}',
    codingCodebookJson: '{}',
    qaRubricJson: '{}',
    promptsJson: '{}',
    modelSettingsJson: '{}',
    calibrationJson: '{}',
    createdAt: '2026-10-23T10:00:00Z',
    updatedAt: '2026-10-23T10:00:00Z',
  } as unknown as ProtocolVersion;
}

describe('M4.3.4 Domain: protocol-selection, adaptive-concurrency, and retry-policy', () => {
  describe('protocol-selection', () => {
    it('returns preferred version if found', () => {
      const v1 = makeMockProtocol('p-1', 1, 'FROZEN');
      const v2 = makeMockProtocol('p-2', 2, 'FROZEN');
      expect(selectActiveProtocolVersion([v1, v2], 'p-1')?.id).toBe('p-1');
    });

    it('falls back to latest frozen if preferred version is not found or null', () => {
      const v1 = makeMockProtocol('p-1', 1, 'FROZEN');
      const v2 = makeMockProtocol('p-2', 2, 'FROZEN');
      expect(selectActiveProtocolVersion([v1, v2], 'non-existent')?.id).toBe('p-2');
      expect(selectActiveProtocolVersion([v1, v2], null)?.id).toBe('p-2');
    });

    it('falls back to latest non-frozen if no frozen version exists', () => {
      const d1 = makeMockProtocol('d-1', 1, 'DRAFT');
      const d2 = makeMockProtocol('d-2', 2, 'DRAFT');
      expect(selectActiveProtocolVersion([d1, d2])?.id).toBe('d-2');
    });

    it('returns null if list is empty', () => {
      expect(selectActiveProtocolVersion([])).toBeNull();
    });
  });

  describe('adaptive-concurrency', () => {
    it('applies capacity penalty by halving and setting penalty duration', () => {
      const state = applyCapacityPenalty(6, 1000);
      expect(state.effectiveConcurrency).toBe(3);
      expect(state.penaltyUntilMs).toBe(1000 + FLEX_PENALTY_DURATION_MS);

      const stateMin = applyCapacityPenalty(1, 1000);
      expect(stateMin.effectiveConcurrency).toBe(1);
    });

    it('steps up on success during penalty window', () => {
      const state = { effectiveConcurrency: 2, penaltyUntilMs: 5000 };
      const step1 = applySuccessStepUp(state, 5, 2000);
      expect(step1.effectiveConcurrency).toBe(3);
      expect(step1.penaltyUntilMs).toBe(5000);

      const capped = applySuccessStepUp({ effectiveConcurrency: 5, penaltyUntilMs: 5000 }, 5, 2000);
      expect(capped.effectiveConcurrency).toBe(5);
    });

    it('resets to base concurrency when penalty expired in applySuccessStepUp', () => {
      const expired = applySuccessStepUp({ effectiveConcurrency: 2, penaltyUntilMs: 1000 }, 5, 2000);
      expect(expired.effectiveConcurrency).toBe(5);
      expect(expired.penaltyUntilMs).toBeNull();

      const nullPenalty = applySuccessStepUp({ effectiveConcurrency: 2, penaltyUntilMs: null }, 5, 2000);
      expect(nullPenalty.effectiveConcurrency).toBe(5);
      expect(nullPenalty.penaltyUntilMs).toBeNull();
    });

    it('computes effective concurrency considering null state and expiration', () => {
      expect(computeEffectiveConcurrency(null, 8, 1000)).toBe(8);
      expect(computeEffectiveConcurrency(undefined, 8, 1000)).toBe(8);

      const activeState = { effectiveConcurrency: 3, penaltyUntilMs: 5000 };
      expect(computeEffectiveConcurrency(activeState, 8, 2000)).toBe(3);

      const expiredState = { effectiveConcurrency: 3, penaltyUntilMs: 5000 };
      expect(computeEffectiveConcurrency(expiredState, 8, 6000)).toBe(8);
    });
  });

  describe('retry-policy (504 and Flex handling)', () => {
    it('identifies 504 and GATEWAY_TIMEOUT as retryable', () => {
      expect(isRetryableErrorCode('504')).toBe(true);
      expect(isRetryableErrorCode(504)).toBe(true);
      expect(isRetryableErrorCode('GATEWAY_TIMEOUT')).toBe(true);
      expect(isRetryableErrorCode('gateway_timeout')).toBe(true);
    });

    it('returns Flex capacity unavailable for flex tier on terminal 504', () => {
      const res504 = evaluateRetryDecision({
        attemptNumber: 3,
        maxAttempts: 3,
        errorCodeOrStatus: '504',
        serviceTier: 'flex',
      });
      expect(res504.shouldRetry).toBe(false);
      expect(res504.terminalReason).toBe('Flex capacity unavailable');

      const resGateway = evaluateRetryDecision({
        attemptNumber: 3,
        maxAttempts: 3,
        errorCodeOrStatus: 'GATEWAY_TIMEOUT',
        serviceTier: 'flex',
      });
      expect(resGateway.shouldRetry).toBe(false);
      expect(resGateway.terminalReason).toBe('Flex capacity unavailable');
    });
  });
});
