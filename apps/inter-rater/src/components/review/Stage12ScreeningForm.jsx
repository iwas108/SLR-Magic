import React, { useState } from 'react';

export function DecisionAndExclusionControls({
  isV2,
  stage,
  protocol,
  currentRow,
  isIncluded,
  isExcluded,
  resolvedEcRules,
  handleInputChange,
}) {
  return (
    <>
      <div className="bg-muted/30 p-3.5 rounded-lg border border-border">
        <label className="block text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2.5">
          Inclusion Decision <span className="text-rose-500">*</span>
        </label>
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => handleInputChange('Human_Decision', 'Include')}
            className={`p-3 rounded-lg border-2 transition-all text-center cursor-pointer ${
              isIncluded
                ? 'bg-emerald-50/60 dark:bg-emerald-900/20 border-emerald-500 text-emerald-800 dark:text-emerald-300 font-bold'
                : 'bg-card border-border text-muted-foreground hover:border-emerald-300 font-semibold'
            }`}
          >
            <div className="text-xs uppercase tracking-wider">Include</div>
            <div className="text-xs opacity-75 mt-0.5">Shortcut: [I]</div>
          </button>

          <button
            type="button"
            onClick={() => handleInputChange('Human_Decision', 'Exclude')}
            className={`p-3 rounded-lg border-2 transition-all text-center cursor-pointer ${
              isExcluded
                ? 'bg-rose-50/60 dark:bg-rose-900/20 border-rose-500 text-rose-800 dark:text-rose-300 font-bold'
                : 'bg-card border-border text-muted-foreground hover:border-rose-300 font-semibold'
            }`}
          >
            <div className="text-xs uppercase tracking-wider">Exclude</div>
            <div className="text-xs opacity-75 mt-0.5">Shortcut: [E]</div>
          </button>
        </div>
      </div>

      {isV2 && stage === 1 && protocol?.inclusionCriteria?.length > 0 && !isExcluded && (
        <div className="bg-muted/30 p-3.5 rounded-lg border border-border space-y-2">
          <span className="block text-xs font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
            Inclusion Criteria Checklist
          </span>
          {protocol.inclusionCriteria.map((ic) => {
            const checks = currentRow.Included_Criteria_Checks || {};
            const checked = Boolean(checks[ic.id]);
            return (
              <label key={ic.id} className="flex items-start gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) =>
                    handleInputChange('Included_Criteria_Checks', {
                      ...checks,
                      [ic.id]: e.target.checked,
                    })
                  }
                  className="mt-0.5 rounded"
                />
                <span>
                  <strong className="font-mono">{ic.id}:</strong> {ic.text}
                </span>
              </label>
            );
          })}
        </div>
      )}

      {isExcluded && resolvedEcRules.length > 0 && (
        <div className="bg-rose-50/30 dark:bg-rose-950/15 p-3.5 rounded-lg border border-rose-200/70 dark:border-rose-900/40 space-y-2">
          <label className="block text-xs font-semibold text-rose-800 dark:text-rose-300 uppercase tracking-wider">
            Select Exclusion Criterion <span className="text-rose-500">*</span>
          </label>
          <div className="space-y-1.5">
            {resolvedEcRules.map((rule, idx) => {
              const isSelected = (currentRow.Human_EC_Trigger || currentRow.Reviewer_EC_Code) === rule.code;
              return (
                <button
                  key={rule.code || idx}
                  type="button"
                  onClick={() => handleInputChange('Human_EC_Trigger', rule.code)}
                  className={`w-full text-left p-3.5 rounded-lg border transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-500'
                      : 'bg-background border-border hover:border-rose-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-0.5">
                    <span
                      className={`px-2 py-0.5 text-xs font-bold rounded uppercase ${
                        isSelected
                          ? 'bg-rose-600 text-white'
                          : 'bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                      }`}
                    >
                      {rule.code}
                    </span>
                    {idx < 9 && <span className="text-xs font-mono text-muted-foreground">[{idx + 1}]</span>}
                  </div>
                  <p className="text-xs text-muted-foreground">{rule.description}</p>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}

export function ReviewerRationaleField({
  isExcluded,
  isV2,
  stage,
  reasoningTemplate,
  onAddReasoningTemplate,
  currentRow,
  handleInputChange,
}) {
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [searchVal, setSearchVal] = useState('');

  return (
    <div className="bg-muted/30 p-3.5 rounded-lg border border-border space-y-2.5">
      <label htmlFor="reviewerReasoning" className="block text-xs font-semibold text-muted-foreground uppercase tracking-wider">
        Reviewer Rationale {(isExcluded || !isV2 || stage <= 2) && <span className="text-rose-500">*</span>}
      </label>

      {reasoningTemplate.length > 0 && (
        <div className="relative">
          <input
            type="text"
            className="w-full px-3 py-1.5 border border-border bg-background rounded-md text-xs outline-none"
            placeholder="Search or add rationale template..."
            value={searchVal}
            onChange={(e) => {
              setSearchVal(e.target.value);
              setIsDropdownOpen(true);
            }}
            onFocus={() => setIsDropdownOpen(true)}
          />
          {isDropdownOpen && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setIsDropdownOpen(false)} />
              <div className="absolute left-0 right-0 mt-1 bg-card border border-border rounded-lg shadow-lg z-20 max-h-40 overflow-y-auto p-1">
                {reasoningTemplate
                  .filter((item) => item.toLowerCase().includes(searchVal.toLowerCase()))
                  .map((item, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        handleInputChange('Human_Rationale', item);
                        setSearchVal('');
                        setIsDropdownOpen(false);
                      }}
                      className="w-full text-left px-2.5 py-1.5 text-xs hover:bg-secondary rounded-md truncate cursor-pointer"
                    >
                      {item}
                    </button>
                  ))}
                {searchVal.trim() && onAddReasoningTemplate && (
                  <button
                    type="button"
                    onClick={() => {
                      const val = searchVal.trim();
                      onAddReasoningTemplate(val);
                      handleInputChange('Human_Rationale', val);
                      setSearchVal('');
                      setIsDropdownOpen(false);
                    }}
                    className="w-full text-left px-2.5 py-1.5 text-xs text-primary font-semibold hover:bg-secondary rounded-md cursor-pointer"
                  >
                    Save &quot;{searchVal.trim()}&quot;
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      )}

      <textarea
        className="w-full px-3 py-2 border border-border bg-background rounded-md text-xs outline-none"
        id="reviewerReasoning"
        rows={3}
        value={currentRow.Human_Rationale || currentRow.Reviewer_Reasoning || ''}
        onChange={(e) => handleInputChange('Human_Rationale', e.target.value)}
        placeholder="Justify your decision..."
      />
    </div>
  );
}
