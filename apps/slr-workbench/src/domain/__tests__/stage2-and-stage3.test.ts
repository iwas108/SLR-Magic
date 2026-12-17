import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_QA_THRESHOLDS } from '../protocol/protocol-version';
import { deriveStage2ScreeningResult } from '../screening/stage2-deriver';
import { parseAndValidateStage2Response } from '../screening/stage2-validator';
import {
  computeQaBand,
  deriveStage3QualityResult,
} from '../screening/stage3-deriver';
import { parseAndValidateStage3Response } from '../screening/stage3-validator';
import {
  mapStage2KeyToExclusionCode,
  mapStage3KeyToQaCode,
} from '../screening/types';
import { verifyQuoteAgainstSource } from '../screening/quote-verifier';

const fixturesDir = path.resolve(process.cwd(), 'fixtures/llm');

const SAMPLE_GREENHOUSE_FULL_TEXT = [
  '[Page 1] We present an executable state-estimation model and model predictive controller for greenhouse irrigation under 1 MB SRAM constraints.',
  '[Page 3] The executable state-estimation model and model predictive controller for greenhouse irrigation tracks soil moisture.',
  '[Page 5] The system is deployed on an STM32H743 microcontroller (ARM Cortex-M7, 480 MHz, 1 MB SRAM) running FreeRTOS. Both state estimation and MPC control law execute on-board the STM32H743 every control step. It is validated in closed loop on a physical greenhouse testbed with real-time soil moisture sensors.',
  '[Page 6] Table II reports an inference cycle latency of 125 us and SRAM footprint of 48 KB on the target. We compared with a conventional PID controller across three irrigation cycles and tested over three 4-hour laboratory irrigation scenarios under varying solar load.',
  '[Page 7] Section V notes that linearised soil model accuracy degrades during rapid saturation events.',
  '[Page 8] Appendix A: state-space matrices A, B, C and Q, R weights are listed in Appendix A.',
].join('\n\n');

const SAMPLE_MOTOR_EXCLUDE_FULL_TEXT = [
  '[Page 2] We design a thermal state observer estimating rotor temperature from stator currents.',
  '[Page 4] The observer is executed on a Raspberry Pi 4 Model B (Quad-core Cortex-A72, 4 GB LPDDR4) and evaluated by replaying the pre-recorded benchmark dataset in offline batch mode.',
].join('\n\n');

describe('Stage 2 & Stage 3 validators and derivers', () => {
  it('maps Stage 2 and Stage 3 keys to canonical codes', () => {
    expect(mapStage2KeyToExclusionCode('EC1')).toBe('EC-1');
    expect(mapStage2KeyToExclusionCode('EC4')).toBe('EC-4');
    expect(mapStage2KeyToExclusionCode('EC5')).toBe('EC-5');
    expect(mapStage2KeyToExclusionCode('EC6')).toBe('EC-6');
    expect(mapStage2KeyToExclusionCode('EC7')).toBe('EC-7');
    expect(mapStage2KeyToExclusionCode('EC8')).toBe('EC-8');
    expect(mapStage2KeyToExclusionCode('EC9')).toBe('EC-9');
    expect(mapStage3KeyToQaCode('QA1')).toBe('QA-1');
    expect(mapStage3KeyToQaCode('QA8')).toBe('QA-8');
  });

  it('validates Stage 2 fixtures and rejects malformed Stage 2 responses', () => {
    const incRaw = fs.readFileSync(
      path.join(fixturesDir, 'stage2-valid-include.json'),
      'utf8'
    );
    const excRaw = fs.readFileSync(
      path.join(fixturesDir, 'stage2-valid-exclude.json'),
      'utf8'
    );
    const malformedRaw = fs.readFileSync(
      path.join(fixturesDir, 'stage2-malformed.json'),
      'utf8'
    );

    expect(
      parseAndValidateStage2Response('```json\n' + incRaw + '\n```').ok
    ).toBe(true);
    expect(parseAndValidateStage2Response(excRaw).ok).toBe(true);
    expect(parseAndValidateStage2Response(malformedRaw).ok).toBe(false);
    expect(parseAndValidateStage2Response('   ').ok).toBe(false);
    expect(parseAndValidateStage2Response('{bad-json').ok).toBe(false);
    expect(parseAndValidateStage2Response('[]').ok).toBe(false);
    expect(
      parseAndValidateStage2Response(
        JSON.stringify({
          criteria: 'not-object',
          twin_label: 'DT_SELF',
          hil: false,
        })
      ).ok
    ).toBe(false);
    expect(
      parseAndValidateStage2Response(
        JSON.stringify({
          criteria: {
            EC4: {
              reasoning: '',
              status: 'NOT_VIOLATED',
              quotes: [{ quote: 'x', location: '' }],
              needs_human: true,
            },
          },
          twin_label: 'DT_SELF',
          hil: false,
        })
      ).ok
    ).toBe(false);

    // Stage 2 output without EC1 fails validation
    const parsedValid = JSON.parse(incRaw);
    delete parsedValid.criteria.EC1;
    expect(parseAndValidateStage2Response(JSON.stringify(parsedValid)).ok).toBe(false);
  });

  it('derives Stage 2 decisions, EC-4..EC-9 priority codes, quote verification, and human routing', () => {
    const incParsed = parseAndValidateStage2Response(
      fs.readFileSync(
        path.join(fixturesDir, 'stage2-valid-include.json'),
        'utf8'
      )
    );
    expect(incParsed.ok).toBe(true);
    if (!incParsed.ok) return;

    const derivedInc = deriveStage2ScreeningResult({
      payload: incParsed.value,
      fullText: SAMPLE_GREENHOUSE_FULL_TEXT,
    });
    expect(derivedInc.decision).toBe('INCLUDE');
    expect(derivedInc.primaryCode).toBe('NONE');
    expect(derivedInc.allCodes).toEqual([]);
    expect(derivedInc.needsHuman).toBe(false);

    const excParsed = parseAndValidateStage2Response(
      fs.readFileSync(
        path.join(fixturesDir, 'stage2-valid-exclude.json'),
        'utf8'
      )
    );
    expect(excParsed.ok).toBe(true);
    if (!excParsed.ok) return;

    const derivedExc = deriveStage2ScreeningResult({
      payload: excParsed.value,
      fullText: SAMPLE_MOTOR_EXCLUDE_FULL_TEXT,
    });
    expect(derivedExc.decision).toBe('EXCLUDE');
    expect(derivedExc.primaryCode).toBe('EC-5');
    expect(derivedExc.allCodes).toEqual(['EC-5', 'EC-6']);
    expect(derivedExc.needsHuman).toBe(false);

    const derivedNeedsHuman = deriveStage2ScreeningResult({
      payload: {
        ...excParsed.value,
        criteria: {
          ...excParsed.value.criteria,
          EC4: {
            ...(excParsed.value.criteria.EC4!),
            needs_human: true,
          },
        },
      },
      fullText: 'Unrelated full text that will fail quote verification.',
      isFullTextGarbledOrShort: true,
    });
    expect(derivedNeedsHuman.needsHuman).toBe(true);
    expect(derivedNeedsHuman.needsHumanReasons).toEqual([
      'UNVERIFIED_QUOTE',
      'CRITERION_NEEDS_HUMAN',
      'GARBLED_FULLTEXT',
    ]);

    // EC-1 violated at Stage 2 gives primary code EC-1
    const ec1Item = { reasoning: 'Survey paper.', status: 'VIOLATED' as const, quotes: [{ quote: 'We present a survey', location: 'Section 1' }], needs_human: false };
    const derivedEc1 = deriveStage2ScreeningResult({
      payload: { ...incParsed.value, criteria: { ...incParsed.value.criteria, EC1: ec1Item } },
      fullText: '[Page 1] We present a survey of digital twins.',
    });
    expect(derivedEc1.decision).toBe('EXCLUDE');
    expect(derivedEc1.primaryCode).toBe('EC-1');
    expect(derivedEc1.allCodes).toEqual(['EC-1']);

    // EC-1 + EC-5 violated gives primary EC-1, with both kept
    const ec5Item = { reasoning: 'Offline replay.', status: 'VIOLATED' as const, quotes: [{ quote: 'offline dataset replay', location: 'Section 4' }], needs_human: false };
    const derivedBoth = deriveStage2ScreeningResult({
      payload: { ...incParsed.value, criteria: { ...incParsed.value.criteria, EC1: ec1Item, EC5: ec5Item } },
      fullText: '[Page 1] We present a survey of digital twins.\n\n[Page 4] Evaluated by offline dataset replay.',
    });
    expect(derivedBoth.decision).toBe('EXCLUDE');
    expect(derivedBoth.primaryCode).toBe('EC-1');
    expect(derivedBoth.allCodes).toEqual(['EC-1', 'EC-5']);

    // Quote-page recording, including not found -> null
    expect(derivedInc.quoteChecks.find((q) => q.quote.includes('125 us'))?.page).toBe(6);
    expect(derivedInc.quoteChecks.find((q) => q.quote.includes('STM32H743'))?.page).toBe(5);

    // Unverified quote -> null page
    const unverifiedCheck = verifyQuoteAgainstSource({ criterionCode: 'EC-4', status: 'VIOLATED', quote: 'nonexistent quote', sourceText: '[Page 1] Text' });
    expect(unverifiedCheck.quoteVerified).toBe(false);
    expect(unverifiedCheck.page).toBeNull();

    // No page layer -> null page
    const noPageLayerCheck = verifyQuoteAgainstSource({ criterionCode: 'EC-4', status: 'VIOLATED', quote: 'plain text quote', sourceText: 'Some plain text quote without page markers' });
    expect(noPageLayerCheck.quoteVerified).toBe(true);
    expect(noPageLayerCheck.page).toBeNull();

    // EC-1 VIOLATED with no quote -> needs human, reason MISSING_EVIDENCE (M4.1.9)
    const ec1NoQuote = { reasoning: 'Survey paper.', status: 'VIOLATED' as const, quotes: [], needs_human: false };
    const derivedEc1NoQuote = deriveStage2ScreeningResult({
      payload: { ...incParsed.value, criteria: { ...incParsed.value.criteria, EC1: ec1NoQuote } },
      fullText: '[Page 1] Some text.',
    });
    expect(derivedEc1NoQuote.decision).toBe('EXCLUDE');
    expect(derivedEc1NoQuote.needsHuman).toBe(true);
    expect(derivedEc1NoQuote.needsHumanReasons).toContain('MISSING_EVIDENCE');

    // EC-6 VIOLATED with no quote (absence) -> does not trigger MISSING_EVIDENCE
    const ec6NoQuote = { reasoning: 'No physical twin.', status: 'VIOLATED' as const, quotes: [], needs_human: false };
    const derivedEc6NoQuote = deriveStage2ScreeningResult({
      payload: { ...incParsed.value, criteria: { ...incParsed.value.criteria, EC6: ec6NoQuote } },
      fullText: '[Page 1] Some text.',
    });
    expect(derivedEc6NoQuote.needsHumanReasons).not.toContain('MISSING_EVIDENCE');
  });

  it('validates Stage 3 fixtures and derives QA totals, bands, and quote verification', () => {
    const modRaw = fs.readFileSync(
      path.join(fixturesDir, 'stage3-valid-moderate.json'),
      'utf8'
    );
    const highRaw = fs.readFileSync(
      path.join(fixturesDir, 'stage3-valid-high.json'),
      'utf8'
    );
    const malformedRaw = fs.readFileSync(
      path.join(fixturesDir, 'stage3-malformed.json'),
      'utf8'
    );

    const modParsed = parseAndValidateStage3Response(
      '```json\n' + modRaw + '\n```'
    );
    const highParsed = parseAndValidateStage3Response(highRaw);
    expect(modParsed.ok).toBe(true);
    expect(highParsed.ok).toBe(true);
    expect(parseAndValidateStage3Response(malformedRaw).ok).toBe(false);
    expect(parseAndValidateStage3Response('   ').ok).toBe(false);
    expect(parseAndValidateStage3Response('{bad').ok).toBe(false);
    expect(parseAndValidateStage3Response('[]').ok).toBe(false);
    expect(
      parseAndValidateStage3Response(JSON.stringify({ items: 'bad' })).ok
    ).toBe(false);
    expect(
      parseAndValidateStage3Response(
        JSON.stringify({
          items: {
            QA1: {
              reasoning: 'ok',
              score: '1.0',
              quotes: [{ quote: 'q', location: '' }],
            },
          },
        })
      ).ok
    ).toBe(false);

    if (!modParsed.ok || !highParsed.ok) return;

    const derivedMod = deriveStage3QualityResult({
      payload: modParsed.value,
      fullText: SAMPLE_GREENHOUSE_FULL_TEXT,
      qaThresholds: DEFAULT_QA_THRESHOLDS,
    });
    expect(derivedMod.qaTotal).toBe(5.5);
    expect(derivedMod.qaBand).toBe('MODERATE');
    expect(derivedMod.needsHuman).toBe(true);

    const derivedHigh = deriveStage3QualityResult({
      payload: highParsed.value,
      fullText: SAMPLE_GREENHOUSE_FULL_TEXT,
      qaThresholds: DEFAULT_QA_THRESHOLDS,
    });
    expect(derivedHigh.qaTotal).toBe(6.5);
    expect(derivedHigh.qaBand).toBe('HIGH');
    expect(derivedHigh.needsHuman).toBe(true);

    expect(computeQaBand(2.5, DEFAULT_QA_THRESHOLDS)).toBe('LOW');

    const derivedMissingQuote = deriveStage3QualityResult({
      payload: {
        items: {
          ...highParsed.value.items,
          QA1: {
            reasoning: 'Scored 1.0 but omitted quote.',
            score: '1.0',
            quotes: [],
          },
        },
      },
      fullText: 'Unrelated full text',
      qaThresholds: DEFAULT_QA_THRESHOLDS,
    });
    expect(derivedMissingQuote.needsHuman).toBe(true);
    expect(derivedMissingQuote.needsHumanReasons).toEqual([
      'UNVERIFIED_QUOTE',
    ]);
  });
});
