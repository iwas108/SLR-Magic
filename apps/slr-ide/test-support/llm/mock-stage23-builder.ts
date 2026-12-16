import type { Stage2Payload, Stage3Payload } from '@/domain/screening/types';

function extractFullTextAndSnippet(userPrompt: string): {
  readonly fullText: string;
  readonly snippet: string;
} {
  const withoutNotice =
    userPrompt.split('\n\n[VALIDATOR REPAIR NOTICE]')[0] ?? userPrompt;
  const ftIdx = withoutNotice.indexOf('Full text:');
  const fullText = (
    ftIdx >= 0
      ? withoutNotice.slice(ftIdx + 'Full text:'.length)
      : withoutNotice
  ).trim();
  const withoutPageTags = fullText.replace(/\[Page\s+\d+\]/gi, ' ').trim();
  const words = withoutPageTags.split(/\s+/).filter((w) => w.length > 0);
  const snippet =
    words.slice(0, Math.min(12, words.length)).join(' ') || 'edge digital twin';
  return { fullText, snippet };
}

export function isStage2Schema(schema: Record<string, unknown>): boolean {
  const props = schema.properties as Record<string, unknown> | undefined;
  const criteria = props?.criteria as Record<string, unknown> | undefined;
  const critProps = criteria?.properties as Record<string, unknown> | undefined;
  return Boolean(critProps && 'EC4' in critProps);
}

export function isStage3Schema(schema: Record<string, unknown>): boolean {
  const props = schema.properties as Record<string, unknown> | undefined;
  return Boolean(props && 'items' in props);
}

function pickQuote(
  fullText: string,
  phrase: string,
  fallbackSnippet: string,
  pageNum: number
): { readonly quote: string; readonly location: string } {
  if (fullText.includes(phrase)) {
    return { quote: phrase, location: `Section ${pageNum}` };
  }
  return { quote: fallbackSnippet, location: 'Section 1' };
}

export function buildMockStage2Payload(userPrompt: string): Stage2Payload {
  const { fullText, snippet } = extractFullTextAndSnippet(userPrompt);
  const lower = fullText.toLowerCase();

  const q1 = pickQuote(fullText, 'A physical asset condition monitoring study.', snippet, 1);
  const q4 = pickQuote(fullText, 'The embedded twin executes on an STM32H743ZI dual-core microcontroller.', snippet, 6);
  const q5 = pickQuote(fullText, 'Direct rotor temperatures were monitored via gallium arsenide fiber-optic probes', snippet, 10);
  const q6 = pickQuote(fullText, 'High-resolution on-chip DWT cycle counters measured execution times', snippet, 11);
  const q7 = pickQuote(fullText, 'The motor was energized through an industrial IGBT variable frequency drive', snippet, 9);
  const q8 = pickQuote(fullText, 'State vectors and covariance matrices reside in 128 KB of zero-wait-state Instruction Tightly Coupled Memory', snippet, 7);

  const passItem = (quoteObj: { readonly quote: string; readonly location: string } | null) => ({
    reasoning:
      'The full text confirms this eligibility criterion is met by the deployed system.',
    status: 'NOT_VIOLATED' as const,
    quotes: quoteObj ? [quoteObj] : [],
    needs_human: false,
  });

  const isEc1Violated =
    userPrompt.includes('[SIMULATE_STAGE2_EC1_VIOLATED]') ||
    lower.includes('review paper') ||
    lower.includes('systematic literature review') ||
    lower.includes('extended abstract only');

  const ec1Item = isEc1Violated
    ? {
        reasoning:
          'The publication is a secondary review or extended abstract only, not a primary research study.',
        status: 'VIOLATED' as const,
        quotes: [q1],
        needs_human: false,
      }
    : passItem(null);

  if (userPrompt.includes('[SIMULATE_STAGE2_UNVERIFIED_QUOTE]')) {
    return {
      criteria: {
        EC1: ec1Item,
        EC4: passItem(q4),
        EC5: {
          reasoning: 'Simulated violation with fabricated quote.',
          status: 'VIOLATED',
          quotes: [
            {
              quote: 'fabricated fulltext quote that does not exist anywhere',
              location: 'Section 99',
            },
          ],
          needs_human: false,
        },
        EC6: passItem(q6),
        EC7: passItem(q7),
        EC8: passItem(null),
        EC9: passItem(null),
      },
      twin_label: 'DT_SELF',
      hil: false,
    };
  }

  if (
    lower.includes('offline batch') ||
    lower.includes('dataset replay') ||
    lower.includes('pure simulation')
  ) {
    return {
      criteria: {
        EC1: ec1Item,
        EC4: passItem(q4),
        EC5: {
          reasoning:
            'The twin is evaluated only on an offline dataset replay or simulation without a physical counterpart.',
          status: 'VIOLATED',
          quotes: [q5],
          needs_human: false,
        },
        EC6: {
          reasoning:
            'No runtime metric on edge hardware is reported in the results section or tables.',
          status: 'VIOLATED',
          quotes: [],
          needs_human: false,
        },
        EC7: passItem(q7),
        EC8: passItem(null),
        EC9: passItem(null),
      },
      twin_label: 'DT_SELF',
      hil: false,
    };
  }

  const needsHumanFlag = userPrompt.includes('[SIMULATE_STAGE2_NEEDS_HUMAN]');
  return {
    criteria: {
      EC1: ec1Item,
      EC4: {
        ...passItem(q4),
        needs_human: needsHumanFlag,
      },
      EC5: passItem(q5),
      EC6: passItem(q6),
      EC7: passItem(q7),
      EC8: passItem(q8),
      EC9: passItem(null),
    },
    twin_label: lower.includes('digital twin') ? 'DT_SELF' : 'DT_FUNCTIONAL',
    hil: lower.includes('hil') || lower.includes('opal-rt'),
  };
}

export function buildMockStage3Payload(userPrompt: string): Stage3Payload {
  const { fullText, snippet } = extractFullTextAndSnippet(userPrompt);
  const lower = fullText.toLowerCase();

  const q1 = pickQuote(fullText, 'Edge digital twins represent a paradigm shift in industrial condition monitoring', snippet, 1);
  const q2 = pickQuote(fullText, 'State vectors and covariance matrices reside in 128 KB of zero-wait-state Instruction Tightly Coupled Memory', snippet, 7);
  const q3 = pickQuote(fullText, 'The normalized root-mean-square error (NRMSE) between estimated and measured torque was 1.42%', snippet, 12);
  const q4 = pickQuote(fullText, 'High-resolution on-chip DWT cycle counters measured execution times', snippet, 11);
  const q5 = pickQuote(fullText, 'We compared the edge twin against a baseline cloud twin implementation hosted on AWS EC2', snippet, 15);
  const q6 = pickQuote(fullText, 'To test long-term integrator drift and numerical saturation, the drive operated continuously', snippet, 14);
  const q7 = pickQuote(fullText, 'Internal validity is constrained by our assumption of symmetric three-phase winding distributions.', snippet, 18);
  const q8 = pickQuote(fullText, 'all C firmware, register configuration files, MATLAB/Simulink reduced-order model generator scripts', snippet, 19);

  const isModerate =
    lower.includes('moderate') ||
    userPrompt.includes('[SIMULATE_STAGE3_MODERATE]');
  const unverifiedQuote = userPrompt.includes(
    '[SIMULATE_STAGE3_UNVERIFIED_QUOTE]'
  );

  const item = (
    score: '1.0' | '0.5' | '0.0',
    reason: string,
    quoteObj: { readonly quote: string; readonly location: string }
  ) => ({
    reasoning: reason,
    score,
    quotes:
      score === '0.0'
        ? []
        : unverifiedQuote
          ? [{ quote: 'nonexistent fabricated qa quote', location: 'Page 99' }]
          : [quoteObj],
  });

  return {
    items: {
      QA1: item(
        '1.0',
        'Objective, physical asset, and deployment operating constraints are stated.',
        q1
      ),
      QA2: item(
        '1.0',
        'Edge hardware processor/memory and software runtime stack are specified.',
        q2
      ),
      QA3: item(
        '1.0',
        'Twin outputs are quantitatively validated against physical counterpart measurements.',
        q3
      ),
      QA4: item(
        isModerate ? '0.5' : '1.0',
        'Runtime metrics are reported on the target edge hardware.',
        q4
      ),
      QA5: item(
        isModerate ? '0.5' : '1.0',
        'Deployed twin is compared against baseline alternatives.',
        q5
      ),
      QA6: item(
        isModerate ? '0.5' : '1.0',
        'Evaluation operating conditions and scenarios are described.',
        q6
      ),
      QA7: item(
        '0.5',
        'Algorithmic and model limitations are discussed in the paper.',
        q7
      ),
      QA8: item(
        isModerate ? '0.5' : '0.0',
        isModerate
          ? 'System equations and architecture are described in detail.'
          : 'No public code or dataset repository link is reported.',
        q8
      ),
    },
  };
}
