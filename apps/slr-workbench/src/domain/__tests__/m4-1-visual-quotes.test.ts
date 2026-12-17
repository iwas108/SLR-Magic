import { describe, expect, it } from 'vitest';
import { verifyEvidenceQuotesAgainstFullText } from '../coding/validate';

describe('M4.1 Domain - Visual Quote Check for Tables and Figures', () => {
  it('marks evidence quotes as CHECK_IN_PDF_VISUAL when location mentions table or figure', () => {
    const evidence = [
      {
        id: 'ev1',
        field: 'sample_size',
        quote: '42 participants in cohort A',
        location: 'Table 2: Demographics',
      },
      {
        id: 'ev2',
        field: 'method',
        quote: 'Unmatched quote in text',
        location: 'Section 3.1',
      },
    ];

    const result = verifyEvidenceQuotesAgainstFullText(
      evidence,
      'This paper studies 100 participants in cohort B.'
    );

    expect(result.verifiedEvidence[0]!.quote_verified).toBe('CHECK_IN_PDF_VISUAL');
    expect(result.verifiedEvidence[1]!.quote_verified).toBe('UNVERIFIED');
    expect(result.unverifiedQuotes).toContain('ev1');
    expect(result.unverifiedQuotes).toContain('ev2');
  });
});
