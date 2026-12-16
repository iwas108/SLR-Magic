import {
  APPRAISAL_FIELDS,
  extractDataAndEvidence,
  extractScoreAndEvidence,
} from './extractors.js';

function applyDecisionFields(data, updates) {
  const finalEval = data.final_evaluation || data.finalEvaluation;
  const decision = finalEval?.decision ?? data.decision ?? data.Human_Decision ?? data.Reviewer_Decision ?? null;
  const exclusionCode =
    finalEval?.exclusion_code ??
    finalEval?.exclusionCode ??
    data.exclusion_code ??
    data.exclusionCode ??
    data.exclusion ??
    data.Human_EC_Trigger ??
    data.Reviewer_EC_Code ??
    null;
  const reasoning =
    finalEval?.reasoning ??
    finalEval?.rationale ??
    data.reasoning ??
    data.rationale ??
    data.Human_Rationale ??
    data.Reviewer_Reasoning ??
    null;

  if (decision) {
    const decStr = String(decision).toLowerCase();
    if (decStr.includes('include')) {
      updates.Human_Decision = 'Include';
      updates.Reviewer_Decision = 'Include';
      updates.Human_EC_Trigger = '';
      updates.Reviewer_EC_Code = '';
    } else if (decStr.includes('exclude')) {
      updates.Human_Decision = 'Exclude';
      updates.Reviewer_Decision = 'Exclude';
    }
  }

  if (exclusionCode && exclusionCode !== 'NONE' && exclusionCode !== 'null') {
    updates.Human_EC_Trigger = String(exclusionCode);
    updates.Reviewer_EC_Code = String(exclusionCode);
  } else if (
    exclusionCode === 'NONE' ||
    exclusionCode === 'null' ||
    (decision && String(decision).toLowerCase().includes('include'))
  ) {
    updates.Human_EC_Trigger = '';
    updates.Reviewer_EC_Code = '';
  }

  if (reasoning) {
    updates.Human_Rationale = String(reasoning);
    updates.Reviewer_Reasoning = String(reasoning);
  }
}

function mapQaScores(qaScoresSource, appraisalReasoning, session, currentAppraisal, isPoolC, updates) {
  if (!qaScoresSource || typeof qaScoresSource !== 'object') return;

  if (isPoolC) {
    const qaRules = session?.metadata?.qa_rules || session?.metadata?.qaRules || [];
    const updatedQAScores = { ...(currentAppraisal.Human_QA_Scores || {}) };
    let hasQAScores = false;

    qaRules.forEach((rule) => {
      const possibleKeys = [
        rule.code,
        rule.code.toLowerCase(),
        rule.code.replace('-', ''),
        rule.code.replace('-', '').toLowerCase(),
        rule.code.replace('-', '_'),
        rule.code.replace('-', '_').toLowerCase(),
      ];

      let num = '';
      const match = rule.code.match(/qa[-_]?(\d+)/i);
      if (match) {
        num = match[1];
        Object.keys(qaScoresSource).forEach((sourceKey) => {
          const nSourceKey = sourceKey.toLowerCase();
          if (
            nSourceKey.startsWith(`qa${num}`) ||
            nSourceKey.startsWith(`qa-${num}`) ||
            nSourceKey.startsWith(`qa_${num}`) ||
            nSourceKey === num ||
            nSourceKey === `gate_${num}` ||
            nSourceKey.includes(`gate_${num}_`)
          ) {
            possibleKeys.push(sourceKey);
          }
        });
      }

      const foundKey = possibleKeys.find((k) => qaScoresSource[k] !== undefined);
      if (foundKey) {
        hasQAScores = true;
        const fallbackReasoning =
          appraisalReasoning[`${foundKey}_analysis`] ||
          appraisalReasoning[foundKey] ||
          (num && appraisalReasoning[`qa${num}_analysis`]) ||
          (num && appraisalReasoning[`qa${num}`]) ||
          '';
        const resolved = extractScoreAndEvidence(qaScoresSource[foundKey], fallbackReasoning);
        updatedQAScores[rule.code] = { value: resolved.value, evidence: resolved.evidence };
      }
    });

    if (hasQAScores) updates.Human_QA_Scores = updatedQAScores;
    return;
  }

  Object.keys(currentAppraisal)
    .filter((k) => !APPRAISAL_FIELDS.includes(k) && k.toLowerCase().startsWith('qa'))
    .forEach((key) => {
      const match = key.match(/qa[-_]?(\d+)/i);
      const possibleKeys = [key, key.toLowerCase()];
      let num = '';
      if (match) {
        num = match[1];
        Object.keys(qaScoresSource).forEach((sourceKey) => {
          const nSourceKey = sourceKey.toLowerCase();
          if (
            nSourceKey.startsWith(`qa${num}`) ||
            nSourceKey.startsWith(`qa-${num}`) ||
            nSourceKey.startsWith(`qa_${num}`) ||
            nSourceKey === num
          ) {
            possibleKeys.push(sourceKey);
          }
        });
      }

      const foundKey = possibleKeys.find((k) => qaScoresSource[k] !== undefined);
      if (foundKey) {
        const fallbackReasoning =
          appraisalReasoning[`${foundKey}_analysis`] ||
          (num && appraisalReasoning[`qa${num}_analysis`]) ||
          '';
        const resolved = extractScoreAndEvidence(qaScoresSource[foundKey], fallbackReasoning);
        updates[key] = {
          value: resolved.value !== null ? String(resolved.value) : '',
          evidence: resolved.evidence,
        };
      }
    });
}

function mapExtractedData(extDataSource, logicTraceObj, session, currentAppraisal, isPoolC, updates) {
  if (!extDataSource || typeof extDataSource !== 'object') return;

  if (isPoolC) {
    const extRules = session?.metadata?.extraction_rules || session?.metadata?.extractionRules || [];
    const updatedExtData = { ...(currentAppraisal.Human_Extracted_Data || {}) };
    let hasExtData = false;

    extRules.forEach((rule) => {
      const possibleKeys = [
        rule.json_key,
        rule.json_key.toLowerCase(),
        rule.json_key.replace(/_/g, ''),
        rule.json_key.replace(/_/g, '-'),
      ];

      let rqPrefix = '';
      const rqMatch = rule.json_key.match(/^(rq\d+[a-z]?)/i);
      if (rqMatch) {
        rqPrefix = rqMatch[1].toLowerCase();
        Object.keys(extDataSource).forEach((sourceKey) => {
          const nSourceKey = sourceKey.toLowerCase();
          if (nSourceKey.startsWith(`${rqPrefix}_`) || nSourceKey === rqPrefix) {
            possibleKeys.push(sourceKey);
          }
        });
      }

      let traceEvidence = '';
      const extMapping = logicTraceObj.extraction_mapping || logicTraceObj.extractionMapping;
      if (extMapping) {
        const expectedTraceKey = `locate_${rule.json_key}`;
        const possibleTraceKeys = [
          expectedTraceKey,
          expectedTraceKey.toLowerCase(),
          expectedTraceKey.replace(/_/g, ''),
        ];
        if (rqPrefix) {
          Object.keys(extMapping).forEach((tKey) => {
            const nTKey = tKey.toLowerCase();
            if (nTKey.startsWith(`locate_${rqPrefix}_`) || nTKey === `locate_${rqPrefix}`) {
              possibleTraceKeys.push(tKey);
            }
          });
        }
        const foundTraceKey = possibleTraceKeys.find((k) => extMapping[k] !== undefined);
        if (foundTraceKey) traceEvidence = extMapping[foundTraceKey] || '';
      }

      const foundKey = possibleKeys.find((k) => extDataSource[k] !== undefined);
      if (foundKey || traceEvidence) {
        hasExtData = true;
        const extItem = foundKey ? extDataSource[foundKey] : null;
        const fallbackEv = traceEvidence || updatedExtData[rule.json_key]?.evidence || '';
        const resolved = extractDataAndEvidence(extItem, fallbackEv);
        updatedExtData[rule.json_key] = {
          value: resolved.value || updatedExtData[rule.json_key]?.value || '',
          evidence: resolved.evidence || updatedExtData[rule.json_key]?.evidence || '',
        };
      }
    });

    if (hasExtData) updates.Human_Extracted_Data = updatedExtData;
    return;
  }

  Object.keys(currentAppraisal)
    .filter((k) => !APPRAISAL_FIELDS.includes(k) && !k.toLowerCase().startsWith('qa'))
    .forEach((key) => {
      const possibleKeys = [
        key,
        key.toLowerCase(),
        key.replace(/_/g, ''),
        key.replace(/_/g, '-'),
      ];
      const foundKey = possibleKeys.find((k) => extDataSource[k] !== undefined);
      if (foundKey) {
        const resolved = extractDataAndEvidence(extDataSource[foundKey]);
        updates[key] = { value: resolved.value, evidence: resolved.evidence };
      }
    });
}

export const parseJSONToAppraisal = (jsonText, session, currentAppraisal = {}) => {
  const data = JSON.parse(jsonText);
  const updates = {};

  const isV2 = session?.metadata?.format === 'slr-review';
  const isPoolC =
    session?.poolType === 'CAL_Pool_C' ||
    session?.poolType === 'pool_c' ||
    session?.poolType === 'QC_Batch';
  const logicTraceObj = data.logic_trace || data.logicTrace || {};
  const appraisalReasoning = logicTraceObj.appraisal_reasoning || logicTraceObj.appraisalReasoning || {};

  applyDecisionFields(data, updates);

  if (isV2) {
    if (data.quality && typeof data.quality === 'object') {
      updates.Human_QA_Scores = { ...(currentAppraisal.Human_QA_Scores || {}), ...data.quality };
    }
    if (data.extracted && typeof data.extracted === 'object') {
      updates.Extracted = { ...(currentAppraisal.Extracted || {}), ...data.extracted };
    }
    if (Array.isArray(data.verifiedQuotes)) updates.Verified_Quotes = data.verifiedQuotes;
    return updates;
  }

  mapQaScores(data.qa_scores || data.qaScores || logicTraceObj || data, appraisalReasoning, session, currentAppraisal, isPoolC, updates);
  mapExtractedData(data.extracted_data || data.extractedData || logicTraceObj || data, logicTraceObj, session, currentAppraisal, isPoolC, updates);

  if (data.logic_trace) updates.logic_trace = data.logic_trace;
  else if (data.logicTrace) updates.logic_trace = data.logicTrace;

  return updates;
};
