import { describe, expect, it } from 'vitest';
import {
  ASSUMED_PDF_TOKENS_PER_PAGE,
  resolveAssumedPdfTokensPerPage,
} from '../screening/prompt-and-cost';

describe('M5.12.3 Domain - PDF Tokens Per Page Resolution', () => {
  it('returns default ASSUMED_PDF_TOKENS_PER_PAGE for STAGE_1 regardless of past usage', () => {
    expect(
      resolveAssumedPdfTokensPerPage({
        stage: 'STAGE_1',
        pastUsage: { callCount: 50, meanInputTokens: 500, meanOutputTokens: 200, meanThinkingTokens: 0, inputTokensPerPage: 800 },
      })
    ).toBe(ASSUMED_PDF_TOKENS_PER_PAGE);
  });

  it('resolves measured tokens for STAGE_2 when sufficient calls exist', () => {
    expect(
      resolveAssumedPdfTokensPerPage({
        stage: 'STAGE_2',
        pastUsage: { callCount: 25, meanInputTokens: 5000, meanOutputTokens: 200, meanThinkingTokens: 0, inputTokensPerPage: 620 },
      })
    ).toBe(620);
  });

  it('falls back to default for STAGE_2 when calls are insufficient or tokensPerPage is missing', () => {
    expect(
      resolveAssumedPdfTokensPerPage({
        stage: 'STAGE_2',
        pastUsage: { callCount: 5, meanInputTokens: 5000, meanOutputTokens: 200, meanThinkingTokens: 0, inputTokensPerPage: 620 },
      })
    ).toBe(ASSUMED_PDF_TOKENS_PER_PAGE);

    expect(
      resolveAssumedPdfTokensPerPage({
        stage: 'STAGE_2',
        pastUsage: { callCount: 25, meanInputTokens: 5000, meanOutputTokens: 200, meanThinkingTokens: 0, inputTokensPerPage: null },
      })
    ).toBe(ASSUMED_PDF_TOKENS_PER_PAGE);

    expect(
      resolveAssumedPdfTokensPerPage({
        stage: 'STAGE_2',
        pastUsage: null,
      })
    ).toBe(ASSUMED_PDF_TOKENS_PER_PAGE);
  });

  it('resolves measured tokens for STAGE_3 and STAGE_4 from own or stage 2 usage', () => {
    expect(
      resolveAssumedPdfTokensPerPage({
        stage: 'STAGE_3',
        pastUsage: { callCount: 2, meanInputTokens: 7000, meanOutputTokens: 300, meanThinkingTokens: 0, inputTokensPerPage: 710 },
      })
    ).toBe(710);

    expect(
      resolveAssumedPdfTokensPerPage({
        stage: 'STAGE_4',
        pastUsage: null,
        stage2PastUsage: { callCount: 20, meanInputTokens: 6000, meanOutputTokens: 250, meanThinkingTokens: 0, inputTokensPerPage: 640 },
      })
    ).toBe(640);

    expect(
      resolveAssumedPdfTokensPerPage({
        stage: 'STAGE_4',
        pastUsage: null,
        stage2PastUsage: { callCount: 20, meanInputTokens: 6000, meanOutputTokens: 250, meanThinkingTokens: 0, inputTokensPerPage: null },
      })
    ).toBe(ASSUMED_PDF_TOKENS_PER_PAGE);

    expect(
      resolveAssumedPdfTokensPerPage({
        stage: 'STAGE_4',
        pastUsage: null,
        stage2PastUsage: null,
      })
    ).toBe(ASSUMED_PDF_TOKENS_PER_PAGE);
  });
});
