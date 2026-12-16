import React, { useState } from 'react';
import { parseJSONToAppraisal } from '../../../lib/autofillParser';
import { AutofillPreviewPane } from './AutofillPreviewPane';

const KNOWN_KEYS = new Set([
  'Human_Decision', 'Reviewer_Decision', 'Human_EC_Trigger', 'Reviewer_EC_Code',
  'Human_Rationale', 'Reviewer_Reasoning', 'Human_QA_Scores', 'Human_Extracted_Data', 'logic_trace',
]);

function buildAutofillSummary(updates) {
  const summaryList = [];
  if (updates.Human_Decision) summaryList.push(`Decision: ${updates.Human_Decision}`);
  if (updates.Human_EC_Trigger) summaryList.push(`Exclusion: ${updates.Human_EC_Trigger}`);
  if (updates.Human_Rationale) {
    const truncated = updates.Human_Rationale.length > 50
      ? `${updates.Human_Rationale.substring(0, 50)}...`
      : updates.Human_Rationale;
    summaryList.push(`Reasoning: "${truncated}"`);
  }
  if (updates.Human_QA_Scores) summaryList.push(`QA Scores: ${Object.keys(updates.Human_QA_Scores).length} criteria populated`);
  if (updates.Human_Extracted_Data) summaryList.push(`Data Extraction: ${Object.keys(updates.Human_Extracted_Data).length} keys populated`);
  const dynamicKeys = Object.keys(updates).filter((k) => !KNOWN_KEYS.has(k));
  if (dynamicKeys.length > 0) {
    const qaCount = dynamicKeys.filter((k) => k.toLowerCase().startsWith('qa')).length;
    const extCount = dynamicKeys.length - qaCount;
    if (qaCount > 0) summaryList.push(`QA Scores: ${qaCount} criteria populated`);
    if (extCount > 0) summaryList.push(`Data Extraction: ${extCount} keys populated`);
  }
  return summaryList.length > 0 ? summaryList : ['Valid JSON, but no matching review keys could be mapped.'];
}

const AutofillModal = ({ isOpen, onClose, onAutofill, session, currentAppraisal, paper }) => {
  const [jsonText, setJsonText] = useState('');
  const [copiedId, setCopiedId] = useState(false);
  const [copiedDetails, setCopiedDetails] = useState(false);
  const [validation, setValidation] = useState({ isValid: false, error: null, updates: null, summary: null });

  if (!isOpen) return null;

  const poolName = session?.poolType || 'Unknown Pool';
  const title = paper?.standard_metadata?.Title || paper?.Title || 'N/A';
  const doi = paper?.standard_metadata?.DOI || paper?.DOI || 'N/A';
  const abstract = paper?.standard_metadata?.Abstract || paper?.Abstract || 'N/A';
  const paperId = paper?.Paper_ID || paper?.id || 'N/A';

  const handleCopyPaperId = async () => {
    if (!paperId || paperId === 'N/A') return;
    try {
      await navigator.clipboard.writeText(String(paperId));
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 2000);
    } catch (err) {
      console.error('Failed to copy Paper ID:', err);
    }
  };

  const handleCopyDetails = async () => {
    try {
      await navigator.clipboard.writeText(`Title: ${title}\nDOI: ${doi}\nAbstract: ${abstract}`);
      setCopiedDetails(true);
      setTimeout(() => setCopiedDetails(false), 2000);
    } catch (err) {
      console.error('Failed to copy paper details:', err);
    }
  };

  const handleTextChange = (e) => {
    const val = e.target.value;
    setJsonText(val);
    if (!val.trim()) {
      setValidation({ isValid: false, error: null, updates: null, summary: null });
      return;
    }
    try {
      const updates = parseJSONToAppraisal(val, session, currentAppraisal);
      setValidation({ isValid: true, error: null, updates, summary: buildAutofillSummary(updates) });
    } catch (err) {
      setValidation({ isValid: false, error: err.message, updates: null, summary: null });
    }
  };

  const handleApply = () => {
    if (validation.isValid && validation.updates) {
      onAutofill(validation.updates);
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 transition-all duration-300">
      <div className="absolute inset-0" onClick={onClose} />
      <div className="bg-white dark:bg-gray-800 rounded-2xl max-w-2xl w-full p-6 shadow-2xl border border-gray-200 dark:border-gray-700 flex flex-col relative z-10 transform scale-100 transition-all max-h-[90vh]">
        <div className="flex justify-between items-center pb-3.5 border-b border-border shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-900/30 flex items-center justify-center text-blue-600 dark:text-blue-400">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M13 10V3L4 14h7v7l9-11h-7z" />
              </svg>
            </div>
            <div>
              <h3 className="text-sm font-black text-gray-900 dark:text-white uppercase tracking-wider">JSON Autofill Validator</h3>
              <p className="text-[10px] text-muted-foreground font-semibold uppercase mt-0.5">
                Active Pool: <span className="text-indigo-600 dark:text-indigo-400">{poolName}</span>
              </p>
            </div>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 transition-colors p-1 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto py-4 space-y-4 min-h-0 text-sm">
          <p className="text-xs text-muted-foreground leading-relaxed font-medium">
            Paste the JSON logic trace output for this study. The system will automatically validate the syntax and map the values to auto-populate the active review form.
          </p>

          <div className="p-4 bg-slate-50 dark:bg-slate-900/60 rounded-xl border border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider shrink-0">Paper ID:</span>
              <button type="button" onClick={handleCopyPaperId} title="Click to copy Paper ID" className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white dark:bg-gray-800 border border-slate-300 dark:border-slate-600 rounded-lg text-xs font-mono font-bold text-slate-800 dark:text-slate-200 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 transition-all cursor-pointer shadow-xs active:scale-95 group">
                <span>{paperId}</span>
                <span className="text-[10px] font-sans font-semibold text-emerald-600 dark:text-emerald-400">{copiedId ? 'Copied!' : 'Copy'}</span>
              </button>
            </div>
            <button type="button" onClick={handleCopyDetails} className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/40 dark:hover:bg-blue-900/60 border border-blue-200 dark:border-blue-800/60 rounded-xl text-xs font-semibold text-blue-700 dark:text-blue-300 transition-all cursor-pointer active:scale-95 shadow-xs">
              <span>{copiedDetails ? 'Paper Details Copied!' : 'Copy Title, Abstract & DOI'}</span>
            </button>
          </div>

          <AutofillPreviewPane jsonText={jsonText} onTextChange={handleTextChange} validation={validation} />
        </div>

        <div className="flex justify-end gap-3 pt-3.5 border-t border-border shrink-0">
          <button onClick={onClose} className="px-4 py-2 border border-gray-300 dark:border-gray-600 hover:bg-gray-100 dark:hover:bg-gray-700/60 text-gray-700 dark:text-gray-300 text-xs font-bold rounded-xl transition-all">
            Cancel
          </button>
          <button
            onClick={handleApply}
            disabled={!validation.isValid}
            className={`px-5 py-2 text-xs font-bold rounded-xl shadow-md transition-all text-white ${
              validation.isValid
                ? 'bg-blue-600 hover:bg-blue-700 hover:shadow-lg hover:shadow-blue-500/10 cursor-pointer active:scale-95'
                : 'bg-gray-300 dark:bg-gray-700 text-gray-500 dark:text-gray-400 cursor-not-allowed shadow-none'
            }`}
          >
            Apply Autofill
          </button>
        </div>
      </div>
    </div>
  );
};

export default AutofillModal;
