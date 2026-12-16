import { isPaperCompleteV2 } from '../lib/slrReviewV2.js';

const LEGACY_APPRAISAL_FIELDS = [
  'Human_Decision', 'Human_EC_Trigger', 'Human_Rationale', 'Reviewer_Name',
  'Reviewer_Decision', 'Reviewer_EC_Code', 'Reviewer_Reasoning', 'Reviewer_Confidence',
  'Human_QA_Scores', 'Extracted', 'Verified_Quotes', 'Included_Criteria_Checks',
];

function hasRuleValueAndEvidence(item, requireNonEmptyString = false) {
  if (item === undefined || item.value === undefined || item.value === null) return false;
  if (requireNonEmptyString ? String(item.value).trim() === '' : item.value === '') return false;
  return Boolean(item.evidence && String(item.evidence).trim() !== '');
}

function isLegacyPoolCComplete(app, metadata) {
  const qaRules = metadata?.qa_rules || metadata?.qaRules || [];
  const qaScores = app.Human_QA_Scores || {};
  for (const rule of qaRules) {
    if (!hasRuleValueAndEvidence(qaScores[rule.code], false)) return false;
  }

  const extRules = metadata?.extraction_rules || metadata?.extractionRules || [];
  const extData = app.Human_Extracted_Data || {};
  for (const rule of extRules) {
    if (!hasRuleValueAndEvidence(extData[rule.json_key], true)) return false;
  }
  return true;
}

function isLegacyDynamicComplete(app) {
  const dynamicKeys = Object.keys(app).filter((k) => !LEGACY_APPRAISAL_FIELDS.includes(k));
  for (const key of dynamicKeys) {
    const item = app[key];
    if (key.toLowerCase().startsWith('qa') && !hasRuleValueAndEvidence(item, false)) {
      return false;
    }
    if (key.toLowerCase().startsWith('rq') && !hasRuleValueAndEvidence(item, true)) {
      return false;
    }
  }
  return true;
}

export function countCompletedPapers(papers, session) {
  if (session?.metadata?.format === 'slr-review') {
    return papers.filter((paper) => isPaperCompleteV2(paper, session.metadata)).length;
  }

  const poolType = session.poolType || session.metadata?.pool_type || session.metadata?.poolType || 'CAL_Pool_A';
  const isPoolC = poolType === 'CAL_Pool_C' || poolType === 'pool_c' || poolType === 'QC_Batch';

  return papers.filter((paper) => {
    const app = paper.appraisal || {};
    const decision = app.Human_Decision || app.Reviewer_Decision;
    if (!decision) return false;

    const rationale = app.Human_Rationale || app.Reviewer_Reasoning;
    const hasBasic = isPoolC || (rationale && String(rationale).trim() !== '');
    if (!hasBasic) return false;

    const ecRules = session.metadata?.ec_rules || session.metadata?.ecRules || [];
    if (decision === 'Exclude' && ecRules.length > 0 && !app.Human_EC_Trigger && !app.Reviewer_EC_Code) {
      return false;
    }

    if (decision === 'Include') {
      return isPoolC ? isLegacyPoolCComplete(app, session.metadata) : isLegacyDynamicComplete(app);
    }
    return true;
  }).length;
}
