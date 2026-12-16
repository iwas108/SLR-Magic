import { isPaperCompleteV2 } from '../lib/slrReviewV2';

const APPRAISAL_FIELDS = [
  'Reviewer_Decision', 'Reviewer_Reasoning', 'Reviewer_Confidence', 'Reviewer_EC_Code',
  'Human_Decision', 'Human_EC_Trigger', 'Human_Rationale', 'Reviewer_Name',
];

export function buildFieldUpdateMap(field, value) {
  const updates = { [field]: value };
  if (field === 'Human_Decision' || field === 'Reviewer_Decision') {
    updates.Human_Decision = value;
    updates.Reviewer_Decision = value;
    if (value === 'Include') {
      updates.Human_EC_Trigger = '';
      updates.Reviewer_EC_Code = '';
    }
  } else if (field === 'Human_Rationale' || field === 'Reviewer_Reasoning') {
    updates.Human_Rationale = value;
    updates.Reviewer_Reasoning = value;
  } else if (field === 'Human_EC_Trigger' || field === 'Reviewer_EC_Code') {
    updates.Human_EC_Trigger = value;
    updates.Reviewer_EC_Code = value;
  }
  return updates;
}

export function normalizeAutofillUpdates(appraisalUpdates) {
  const updates = { ...appraisalUpdates };
  if (updates.Human_Decision !== undefined) {
    updates.Reviewer_Decision = updates.Human_Decision;
    if (updates.Human_Decision === 'Include') {
      updates.Human_EC_Trigger = '';
      updates.Reviewer_EC_Code = '';
    }
  }
  if (updates.Human_EC_Trigger !== undefined) updates.Reviewer_EC_Code = updates.Human_EC_Trigger;
  if (updates.Human_Rationale !== undefined) updates.Reviewer_Reasoning = updates.Human_Rationale;
  return updates;
}

export function checkPaperValidity(paper, session) {
  if (!paper) return false;
  if (session?.metadata?.format === 'slr-review') {
    return isPaperCompleteV2(paper, session.metadata);
  }
  const app = paper.appraisal || {};
  const decision = app.Human_Decision || app.Reviewer_Decision;
  const rationale = app.Human_Rationale || app.Reviewer_Reasoning;
  const ecTrigger = app.Human_EC_Trigger || app.Reviewer_EC_Code;
  const pool = session?.poolType || session?.metadata?.pool_type || '';
  const isCStyle = pool === 'CAL_Pool_C' || pool === 'pool_c' || pool === 'QC_Batch';
  if (!decision || (!isCStyle && (!rationale || String(rationale).trim() === ''))) return false;
  const ecRules = session?.metadata?.ec_rules || session?.metadata?.ecRules || [];
  if (decision === 'Exclude' && ecRules.length > 0 && !ecTrigger) return false;
  if (decision === 'Include' && !isCStyle) {
    for (const key of Object.keys(app).filter((k) => !APPRAISAL_FIELDS.includes(k))) {
      const item = app[key];
      if ((key.toLowerCase().startsWith('qa') || key.toLowerCase().startsWith('rq')) && (!item?.value || !item?.evidence)) {
        return false;
      }
    }
  }
  return true;
}
