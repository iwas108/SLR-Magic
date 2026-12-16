export const APPRAISAL_FIELDS = [
  'Human_Decision', 'Human_EC_Trigger', 'Human_Rationale', 'Reviewer_Name',
  'Reviewer_Decision', 'Reviewer_EC_Code', 'Reviewer_Reasoning', 'Reviewer_Confidence',
];

export function extractScoreAndEvidence(scoreData, fallbackEvidence = '') {
  if (scoreData === undefined || scoreData === null) return { value: null, evidence: '' };

  let numVal = null;
  let evidenceVal = '';

  if (typeof scoreData === 'object' && !Array.isArray(scoreData)) {
    if (scoreData.score !== undefined && scoreData.score !== null) {
      numVal = Number(scoreData.score);
    } else if (scoreData.value !== undefined && scoreData.value !== null) {
      numVal = Number(scoreData.value);
    } else if (scoreData.val !== undefined && scoreData.val !== null) {
      numVal = Number(scoreData.val);
    } else if (scoreData.numeric_score !== undefined && scoreData.numeric_score !== null) {
      numVal = Number(scoreData.numeric_score);
    } else {
      const nonMeta = Object.entries(scoreData).find(([k, v]) => {
        const isMeta = [
          'exact_quote', 'quote', 'evidence', 'text', 'snippet', 'reasoning',
          'justification', 'analysis', 'rationale', 'explanation', 'logic_trace',
        ].includes(k.toLowerCase());
        return !isMeta && (typeof v === 'number' || typeof v === 'boolean' || (typeof v === 'string' && v.length < 50));
      });
      if (nonMeta) numVal = Number(nonMeta[1]);
    }

    evidenceVal = String(
      scoreData.exact_quote ||
      scoreData.quote ||
      scoreData.evidence ||
      scoreData.text ||
      scoreData.inner_gate_reasoning ||
      scoreData.innerGateReasoning ||
      fallbackEvidence ||
      ''
    );
  } else {
    numVal = Number(scoreData);
    if (fallbackEvidence) evidenceVal = String(fallbackEvidence);
  }

  if (Number.isNaN(numVal)) numVal = null;
  return { value: numVal, evidence: evidenceVal };
}

export function extractDataAndEvidence(extItem, fallbackEvidence = '') {
  if (extItem === undefined || extItem === null) return { value: '', evidence: '' };

  let rawVal = '';
  let evidenceVal = '';

  if (typeof extItem === 'object' && !Array.isArray(extItem)) {
    rawVal = extItem.value ?? extItem.val ?? extItem.data ?? extItem.extracted_value ?? '';
    evidenceVal = String(
      extItem.exact_quote ||
      extItem.quote ||
      extItem.evidence ||
      extItem.text ||
      fallbackEvidence ||
      ''
    );
  } else if (Array.isArray(extItem)) {
    rawVal = extItem;
    if (fallbackEvidence) evidenceVal = String(fallbackEvidence);
  } else {
    rawVal = String(extItem);
    if (fallbackEvidence) evidenceVal = String(fallbackEvidence);
  }

  let val = rawVal;
  if (Array.isArray(rawVal)) {
    val = rawVal.map((item) => String(item).trim()).filter(Boolean);
  } else if (rawVal !== undefined && rawVal !== null) {
    val = String(rawVal);
  }

  return { value: val, evidence: evidenceVal };
}
