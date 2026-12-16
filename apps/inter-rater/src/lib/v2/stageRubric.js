export const STAGE_METADATA = {
  1: {
    stage: 1,
    code: 'STAGE_1',
    label: 'Stage 1: Title & Abstract Screening',
    shortLabel: 'Stage 1 (T&A)',
    requiresFullText: false,
  },
  2: {
    stage: 2,
    code: 'STAGE_2',
    label: 'Stage 2: Full-Text Eligibility',
    shortLabel: 'Stage 2 (Full-Text)',
    requiresFullText: true,
  },
  3: {
    stage: 3,
    code: 'STAGE_3',
    label: 'Stage 3: Quality Appraisal',
    shortLabel: 'Stage 3 (QA)',
    requiresFullText: true,
  },
  4: {
    stage: 4,
    code: 'STAGE_4',
    label: 'Stage 4: Dynamic Codebook Extraction',
    shortLabel: 'Stage 4 (Codebook)',
    requiresFullText: true,
  },
};

const DEFAULT_STAGE3_RUBRIC = [
  {
    code: 'QA-1',
    title: 'Research Aims & Scope Clarity',
    rubric: '1.0 explicit aims & scope; 0.5 partially stated; 0.0 unclear',
    fatal: false,
  },
  {
    code: 'QA-2',
    title: 'Methodological Rigor & Reproducibility',
    rubric: '1.0 reproducible design & metrics; 0.5 partial details; 0.0 insufficient',
    fatal: false,
  },
  {
    code: 'QA-3',
    title: 'Evidence & Reporting Transparency',
    rubric: '1.0 empirical evidence & limitations reported; 0.5 partial; 0.0 missing',
    fatal: false,
  },
];

export function getStageMeta(stage) {
  return STAGE_METADATA[Number(stage)] || STAGE_METADATA[1];
}

export function isSlrReviewV2Payload(parsed) {
  return Boolean(parsed && typeof parsed === 'object' && parsed.format === 'slr-review');
}

export function isSignedConsensusV2Payload(parsed) {
  return Boolean(parsed && typeof parsed === 'object' && parsed.format === 'slr-review-consensus');
}

export function normalizeDecisionValue(raw) {
  if (!raw) return '';
  const upper = String(raw).trim().toUpperCase();
  if (upper === 'INCLUDE') return 'INCLUDE';
  if (upper === 'EXCLUDE') return 'EXCLUDE';
  return upper;
}

export function resolveStageQaRubric(protocol) {
  if (Array.isArray(protocol?.qaRubric) && protocol.qaRubric.length > 0) {
    return protocol.qaRubric;
  }
  return DEFAULT_STAGE3_RUBRIC;
}

export function computeQaSummaryV2(qaScores = {}, qaRubric = [], qaThresholds = null) {
  const totalCount = qaRubric.length;
  const maxScore = qaRubric.reduce((sum, item) => sum + (Number.isFinite(Number(item?.maxScore)) ? Number(item.maxScore) : 1), 0);
  let totalScore = 0;
  let answeredCount = 0;
  let fatalFlaw = false;
  const fatalCodes = [];

  for (const item of qaRubric) {
    const entry = qaScores?.[item.code];
    const rawVal = entry && typeof entry === 'object' ? entry.value : entry;
    if (rawVal !== undefined && rawVal !== null && rawVal !== '') {
      const numeric = Number(rawVal);
      if (Number.isFinite(numeric)) {
        totalScore += numeric;
        answeredCount += 1;
        if (item.fatal === true && numeric === 0) {
          fatalFlaw = true;
          fatalCodes.push(item.code);
        }
      }
    }
  }

  const allAnswered = totalCount > 0 && answeredCount === totalCount;
  const highMin =
    qaThresholds && Number.isFinite(qaThresholds.highMin)
      ? qaThresholds.highMin
      : maxScore * 0.75;
  const moderateMin =
    qaThresholds && Number.isFinite(qaThresholds.moderateMin)
      ? qaThresholds.moderateMin
      : maxScore * 0.5;

  let band = 'PENDING';
  if (allAnswered) {
    if (fatalFlaw || totalScore < moderateMin) band = 'LOW';
    else if (totalScore >= highMin) band = 'HIGH';
    else band = 'MODERATE';
  }

  return {
    totalScore: Math.round(totalScore * 100) / 100,
    maxScore,
    answeredCount,
    totalCount,
    allAnswered,
    highMin,
    moderateMin,
    band,
    fatalFlaw,
    fatalCodes,
  };
}
