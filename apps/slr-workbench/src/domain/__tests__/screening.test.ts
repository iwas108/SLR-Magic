import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  computeQuoteTokenSetRatio,
  findPageForQuote,
  normalizeTextForQuoteMatch,
  verifyQuoteAgainstSource,
} from '../screening/quote-verifier';
import { deriveStage1ScreeningResult } from '../screening/stage1-deriver';
import { parseAndValidateStage1Response } from '../screening/stage1-validator';

const fixturesDir = path.resolve(process.cwd(), 'fixtures/llm');

describe('Stage 1 quote verification, schema contract validation, and deriver', () => {
  it('normalizes ligatures, line-break hyphenation, quotes, and verifies exact/fuzzy/unverified quotes', () => {
    expect(
      normalizeTextForQuoteMatch('micro-\ncontroller \uFB01lter \u201Cedge\u201D \u2018ok\u2019 \u2014 test')
    ).toBe('microcontroller filter "edge" \'ok\' - test');

    expect(computeQuoteTokenSetRatio('', 'source text')).toBe(0);
    expect(computeQuoteTokenSetRatio('quote text', '')).toBe(0);
    expect(computeQuoteTokenSetRatio('hello world', 'hello there world')).toBe(1);

    const notReq = verifyQuoteAgainstSource({
      criterionCode: 'EC-1',
      status: 'NOT_VIOLATED',
      quote: '   ',
      sourceText: 'Any source text',
    });
    expect(notReq.quoteVerified).toBe(true);
    expect(notReq.matchType).toBe('NOT_REQUIRED');

    const emptyViolated = verifyQuoteAgainstSource({
      criterionCode: 'EC-1',
      status: 'VIOLATED',
      quote: '   ',
      sourceText: 'Any source text',
    });
    expect(emptyViolated.quoteVerified).toBe(false);
    expect(emptyViolated.matchType).toBe('UNVERIFIED');

    const punctOnlyQuote = verifyQuoteAgainstSource({
      criterionCode: 'EC-1',
      status: 'VIOLATED',
      quote: '...',
      sourceText: 'Some text without ellipsis',
    });
    expect(punctOnlyQuote.quoteVerified).toBe(false);

    const emptySource = verifyQuoteAgainstSource({
      criterionCode: 'EC-1',
      status: 'VIOLATED',
      quote: 'systematic review',
      sourceText: '   ',
    });
    expect(emptySource.quoteVerified).toBe(false);

    const exactLinebreak = verifyQuoteAgainstSource({
      criterionCode: 'EC-2',
      status: 'VIOLATED',
      quote: 'microcontroller filter for clinical rehabilitation',
      sourceText:
        'We present a micro-\r\ncontroller \uFB01lter for clinical rehabilitation of patients.',
    });
    expect(exactLinebreak.quoteVerified).toBe(true);
    expect(exactLinebreak.matchType).toBe('EXACT');

    const strippedExact = verifyQuoteAgainstSource({
      criterionCode: 'EC-2',
      status: 'VIOLATED',
      quote: 'clinical rehabilitation of patients',
      sourceText: 'clinical, rehabilitation: of patients!',
    });
    expect(strippedExact.quoteVerified).toBe(true);
    expect(strippedExact.matchType).toBe('EXACT');

    const fuzzyMatch = verifyQuoteAgainstSource({
      criterionCode: 'EC-3',
      status: 'VIOLATED',
      quote: 'alpha beta gamma delta epsilon zeta eta theta iota kappa',
      sourceText: 'alpha beta gamma delta epsilon zeta eta theta iota lambda',
    });
    expect(fuzzyMatch.quoteVerified).toBe(true);
    expect(fuzzyMatch.matchType).toBe('FUZZY');

    const unverified = verifyQuoteAgainstSource({
      criterionCode: 'EC-3',
      status: 'VIOLATED',
      quote: 'completely fabricated quote not in abstract',
      sourceText: 'Closed-loop greenhouse irrigation control on STM32.',
    });
    expect(unverified.quoteVerified).toBe(false);
    expect(unverified.matchType).toBe('UNVERIFIED');

    const visualCheck = verifyQuoteAgainstSource({
      criterionCode: 'EC-6',
      status: 'VIOLATED',
      quote: 'unmatched visual data',
      location: 'Figure 3',
      sourceText: 'Some source text without that quote',
    });
    expect(visualCheck.quoteVerified).toBe(false);
    expect(visualCheck.matchType).toBe('CHECK_IN_PDF_VISUAL');
    expect(visualCheck.page).toBeNull();

    // findPageForQuote branches
    expect(findPageForQuote({ quote: '', sourceText: '[Page 1] text' })).toBeNull();
    expect(findPageForQuote({ quote: '-\n', sourceText: '[Page 1] text' })).toBeNull();
    expect(findPageForQuote({ quote: 'test', sourceText: 'no pages here' })).toBeNull();
    expect(findPageForQuote({ quote: 'test', sourceText: '', pages: [{ pageNumber: 7, text: 'this is a test' }] })).toBe(7);

    // Stripped match on page
    const strippedPage = verifyQuoteAgainstSource({
      criterionCode: 'EC-2',
      status: 'VIOLATED',
      quote: 'clinical rehabilitation of patients',
      sourceText: '[Page 2] clinical, rehabilitation: of patients!',
    });
    expect(strippedPage.quoteVerified).toBe(true);
    expect(strippedPage.page).toBe(2);

    // Fuzzy match on page
    const fuzzyPage = verifyQuoteAgainstSource({
      criterionCode: 'EC-3',
      status: 'VIOLATED',
      quote: 'alpha beta gamma delta epsilon zeta eta theta iota kappa',
      sourceText: '[Page 3] alpha beta gamma delta epsilon zeta eta theta iota lambda',
    });
    expect(fuzzyPage.quoteVerified).toBe(true);
    expect(fuzzyPage.page).toBe(3);

    // Multi-page fuzzy match picks best page
    const multiPageFuzzy = verifyQuoteAgainstSource({
      criterionCode: 'EC-3',
      status: 'VIOLATED',
      quote: 'alpha beta gamma delta epsilon zeta eta theta iota kappa',
      sourceText: '[Page 1] different text\n\n[Page 4] alpha beta gamma delta epsilon zeta eta theta iota lambda',
    });
    expect(multiPageFuzzy.quoteVerified).toBe(true);
    expect(multiPageFuzzy.page).toBe(4);
  });

  it('enforces order-preserving sliding window, exact numbers, and page break matching (M4.1.9)', () => {
    const paperText =
      '[Page 1] In this work, the authors conducted a randomized clinical trial with 50 patients.\n' +
      '[Page 2] The digital twin runs on an edge device with real-time feedback.';

    // 1. Scrambled-word quote is UNVERIFIED
    const scrambled = verifyQuoteAgainstSource({
      criterionCode: 'EC-1',
      status: 'VIOLATED',
      quote: 'patients 50 with trial clinical randomized a conducted authors the work this in',
      sourceText: paperText,
    });
    expect(scrambled.quoteVerified).toBe(false);
    expect(scrambled.matchType).toBe('UNVERIFIED');

    // 2. One changed number is UNVERIFIED
    const changedNumber = verifyQuoteAgainstSource({
      criterionCode: 'EC-1',
      status: 'VIOLATED',
      quote: 'the authors conducted a randomized clinical trial with 20 patients',
      sourceText: paperText,
    });
    expect(changedNumber.quoteVerified).toBe(false);
    expect(changedNumber.matchType).toBe('UNVERIFIED');

    // 3. Dropped citation "[12]" is FUZZY
    const paperWithCitation = 'In this work, the authors conducted a clinical trial [12] involving 50 patients.';
    const droppedCitation = verifyQuoteAgainstSource({
      criterionCode: 'EC-1',
      status: 'VIOLATED',
      quote: 'the authors conducted a clinical trial involving 50 patients',
      sourceText: paperWithCitation,
    });
    expect(droppedCitation.quoteVerified).toBe(true);
    expect(droppedCitation.matchType).toBe('FUZZY');

    // 4. Quote across a page break is verified, with its start page
    const acrossPageBreak = verifyQuoteAgainstSource({
      criterionCode: 'EC-1',
      status: 'VIOLATED',
      quote: 'clinical trial with 50 patients. The digital twin runs',
      sourceText: paperText,
    });
    expect(acrossPageBreak.quoteVerified).toBe(true);
    expect(acrossPageBreak.page).toBe(1);

    // 5. The first page of a PDF is page 1
    const firstPageCheck = verifyQuoteAgainstSource({
      criterionCode: 'EC-1',
      status: 'VIOLATED',
      quote: 'In this work, the authors conducted',
      sourceText: paperText,
    });
    expect(firstPageCheck.quoteVerified).toBe(true);
    expect(firstPageCheck.page).toBe(1);
  });

  it('validates fixture outputs in fixtures/llm/ and rejects malformed responses', () => {
    const validIncRaw = fs.readFileSync(path.join(fixturesDir, 'stage1-valid-include.json'), 'utf8');
    const validExcRaw = fs.readFileSync(path.join(fixturesDir, 'stage1-valid-exclude.json'), 'utf8');
    const lowConfRaw = fs.readFileSync(
      path.join(fixturesDir, 'stage1-low-confidence-exclude.json'),
      'utf8'
    );
    const malformedRaw = fs.readFileSync(path.join(fixturesDir, 'stage1-malformed.json'), 'utf8');

    expect(parseAndValidateStage1Response('```json\n' + validIncRaw + '\n```').ok).toBe(true);
    expect(parseAndValidateStage1Response(validExcRaw).ok).toBe(true);
    expect(parseAndValidateStage1Response(lowConfRaw).ok).toBe(true);

    expect(parseAndValidateStage1Response(malformedRaw).ok).toBe(false);
    expect(parseAndValidateStage1Response('   ').ok).toBe(false);
    expect(parseAndValidateStage1Response('{not-json').ok).toBe(false);
    expect(parseAndValidateStage1Response('[]').ok).toBe(false);
    expect(
      parseAndValidateStage1Response(
        JSON.stringify({
          criteria: 'not-an-object',
          twin_label: 'DT_SELF',
          abstract_missing: false,
          confidence: 'HIGH',
        })
      ).ok
    ).toBe(false);
    expect(
      parseAndValidateStage1Response(
        JSON.stringify({
          criteria: { EC1: null, EC2: null, EC3: null },
          twin_label: 'DT_SELF',
          abstract_missing: false,
          confidence: 'HIGH',
        })
      ).ok
    ).toBe(false);
  });

  it('derives Stage 1 decisions, primary and all exclusion codes, and human routing rules', () => {
    const validInc = parseAndValidateStage1Response(
      fs.readFileSync(path.join(fixturesDir, 'stage1-valid-include.json'), 'utf8')
    );
    expect(validInc.ok).toBe(true);
    if (!validInc.ok) return;

    const derivedInc = deriveStage1ScreeningResult({
      payload: { ...validInc.value, confidence: 'LOW' },
      title: 'Greenhouse Irrigation Digital Twin',
      abstract: 'Executable state-estimation and model predictive control.',
    });
    expect(derivedInc.decision).toBe('INCLUDE');
    expect(derivedInc.primaryCode).toBe('NONE');
    expect(derivedInc.allCodes).toEqual([]);
    expect(derivedInc.needsHuman).toBe(false);

    const validExc = parseAndValidateStage1Response(
      fs.readFileSync(path.join(fixturesDir, 'stage1-valid-exclude.json'), 'utf8')
    );
    expect(validExc.ok).toBe(true);
    if (!validExc.ok) return;

    const derivedExcVerified = deriveStage1ScreeningResult({
      payload: validExc.value,
      title: 'A Digital Twin of the 6G Vehicular Edge Computing Network for Task Offloading',
      abstract: 'Our system predicts task offloading delay across mobile edge servers.',
    });
    expect(derivedExcVerified.decision).toBe('EXCLUDE');
    expect(derivedExcVerified.primaryCode).toBe('EC-2');
    expect(derivedExcVerified.allCodes).toEqual(['EC-2', 'EC-3']);
    expect(derivedExcVerified.needsHuman).toBe(false);

    const derivedUnverified = deriveStage1ScreeningResult({
      payload: {
        ...validExc.value,
        confidence: 'LOW',
        abstract_missing: true,
      },
      title: 'Unrelated Title',
      abstract: 'No matching quote in this text.',
    });
    expect(derivedUnverified.needsHuman).toBe(true);
    expect(derivedUnverified.needsHumanReasons).toEqual([
      'UNVERIFIED_QUOTE',
      'LOW_CONFIDENCE_EXCLUDE',
      'ABSTRACT_MISSING_EXCLUDE',
    ]);
  });
});
