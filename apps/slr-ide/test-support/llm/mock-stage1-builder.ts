import type { Stage1Payload } from '@/domain/screening/types';

export function extractRecordTextFromUserPrompt(userPrompt: string): {
  readonly title: string;
  readonly abstract: string;
} {
  const titleMatch = userPrompt.match(/^Title:\s*(.+)$/m);
  const abstractMatch = userPrompt.match(
    /^Abstract:\s*([\s\S]*?)(?:\n\n\[VALIDATOR REPAIR NOTICE\]|$)/m
  );
  return {
    title: (titleMatch?.[1] ?? '').trim(),
    abstract: (abstractMatch?.[1] ?? '').trim(),
  };
}

export function pickVerbatimSnippet(title: string, abstract: string): string {
  const source =
    abstract && abstract !== '(Abstract missing)' ? abstract : title;
  const words = source.split(/\s+/).filter((w) => w.length > 0);
  return words.slice(0, Math.min(12, words.length)).join(' ');
}

export function buildMockStage1Payload(userPrompt: string): Stage1Payload {
  const { title, abstract } = extractRecordTextFromUserPrompt(userPrompt);
  const combinedLower = `${title} ${abstract}`.toLowerCase();
  const abstractMissing =
    !abstract ||
    abstract === '(Abstract missing)' ||
    abstract.split(/\s+/).filter(Boolean).length < 15;
  const snippet = pickVerbatimSnippet(title, abstract);

  const notViolated = {
    reasoning:
      'No violation of this eligibility criterion is shown in the title or abstract.',
    status: 'NOT_VIOLATED' as const,
    quote: '',
  };

  if (userPrompt.includes('[SIMULATE_UNVERIFIED_QUOTE]')) {
    return {
      criteria: {
        EC1: notViolated,
        EC2: {
          reasoning: 'Out-of-scope domain simulated with unverified quote.',
          status: 'VIOLATED',
          quote: 'fabricated quote not present anywhere in record text',
        },
        EC3: notViolated,
      },
      twin_label: 'DT_SELF',
      abstract_missing: abstractMissing,
      confidence: 'HIGH',
    };
  }
  if (
    combinedLower.includes('survey') ||
    combinedLower.includes('systematic review') ||
    combinedLower.includes('bibliometric') ||
    combinedLower.includes('scoping review')
  ) {
    return {
      criteria: {
        EC1: {
          reasoning:
            'The record is a secondary review or survey paper rather than a primary empirical study.',
          status: 'VIOLATED',
          quote: snippet,
        },
        EC2: notViolated,
        EC3: notViolated,
      },
      twin_label: 'UNCLEAR',
      abstract_missing: abstractMissing,
      confidence: 'HIGH',
    };
  }
  if (
    combinedLower.includes('vehicular') ||
    combinedLower.includes('6g') ||
    combinedLower.includes('task offloading') ||
    combinedLower.includes('clinical') ||
    combinedLower.includes('patient') ||
    combinedLower.includes('metaverse')
  ) {
    return {
      criteria: {
        EC1: notViolated,
        EC2: {
          reasoning:
            'The twin models an out-of-scope network, human-health, or visualization-only system.',
          status: 'VIOLATED',
          quote: snippet,
        },
        EC3: notViolated,
      },
      twin_label: 'DT_SELF',
      abstract_missing: abstractMissing,
      confidence: 'HIGH',
    };
  }
  if (
    combinedLower.includes('dashboard') ||
    combinedLower.includes('monitoring only') ||
    combinedLower.includes('visualization') ||
    combinedLower.includes('ambiguous')
  ) {
    return {
      criteria: {
        EC1: notViolated,
        EC2: notViolated,
        EC3: {
          reasoning:
            'The abstract describes a monitoring dashboard without a clear predictive or state-estimation model.',
          status: 'VIOLATED',
          quote: snippet,
        },
      },
      twin_label: 'DT_SELF',
      abstract_missing: abstractMissing,
      confidence: 'LOW',
    };
  }
  return {
    criteria: {
      EC1: notViolated,
      EC2: notViolated,
      EC3: notViolated,
    },
    twin_label: combinedLower.includes('digital twin')
      ? 'DT_SELF'
      : 'DT_FUNCTIONAL_CANDIDATE',
    abstract_missing: abstractMissing,
    confidence: 'HIGH',
  };
}
