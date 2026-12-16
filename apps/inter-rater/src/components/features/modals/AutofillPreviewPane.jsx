import React from 'react';

export function AutofillPreviewPane({
  jsonText,
  onTextChange,
  validation,
}) {
  return (
    <>
      <textarea
        value={jsonText}
        onChange={onTextChange}
        placeholder={`Paste raw JSON here...\nExample:\n{\n  "final_evaluation": {\n    "decision": "INCLUDE",\n    "reasoning": "No explicit exclusion found."\n  }\n}`}
        className="w-full h-56 p-3 font-mono text-[11px] border border-gray-300 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 rounded-xl focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none text-gray-800 dark:text-gray-200 transition-all resize-none shrink-0"
      />

      {!jsonText.trim() ? (
        <div className="p-4 bg-gray-50 dark:bg-gray-900/40 rounded-xl border border-border text-xs font-semibold text-muted-foreground flex items-center gap-2">
          <svg className="w-4 h-4 text-gray-400 dark:text-gray-600 animate-pulse" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M8 12h.01M12 12h.01M16 12h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          Waiting for JSON input...
        </div>
      ) : !validation.isValid ? (
        <div className="p-4 bg-rose-50/50 dark:bg-rose-950/10 rounded-xl border border-rose-200 dark:border-rose-900/30 text-xs text-rose-800 dark:text-rose-300 flex items-start gap-2.5">
          <span className="text-base shrink-0 leading-none">❌</span>
          <div className="space-y-1">
            <span className="font-bold block">Invalid JSON Syntax</span>
            <span className="font-mono text-[10px] opacity-90 block leading-normal">{validation.error}</span>
          </div>
        </div>
      ) : (
        <div className="p-4 bg-emerald-50/40 dark:bg-emerald-950/10 rounded-xl border border-emerald-200 dark:border-emerald-900/30 text-xs text-emerald-800 dark:text-emerald-300 flex items-start gap-2.5">
          <span className="text-base shrink-0 leading-none">🟢</span>
          <div className="space-y-2 flex-1 min-w-0">
            <span className="font-black block uppercase tracking-wider text-[10px] text-emerald-700 dark:text-emerald-400">JSON Parsed Successfully</span>
            <div className="space-y-1.5">
              <span className="font-bold opacity-80 block">Detected parameters to autofill:</span>
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {validation.summary.map((sum, i) => (
                  <span
                    key={i}
                    className="px-2 py-0.5 bg-emerald-100/50 dark:bg-emerald-900/30 border border-emerald-200/50 dark:border-emerald-800/40 rounded-md font-semibold text-[10px] tracking-wide text-emerald-800 dark:text-emerald-300"
                  >
                    {sum}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
