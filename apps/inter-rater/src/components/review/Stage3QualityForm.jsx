import React from 'react';

export function V2Stage3QualityForm({ v2QaRubric, v2QaSummary, currentRow, handleNestedDynamicChange }) {
  return (
    <div className="space-y-3">
      <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
        Quality Appraisal Rubric ({v2QaRubric.length} items)
      </h3>
      {v2QaRubric.map((rule) => {
        const qaScores = currentRow.Human_QA_Scores || {};
        const item = qaScores[rule.code] || { value: null, evidence: '' };
        const options = Array.isArray(rule.options) && rule.options.length > 0
          ? rule.options.map(String)
          : ['1.0', '0.5', '0.0'];

        return (
          <div key={rule.code} className="bg-muted/30 p-3.5 rounded-lg border border-border space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-bold text-foreground">
                {rule.code}: {rule.title}
              </h4>
              {rule.fatal && (
                <span className="px-1.5 py-0.5 bg-rose-100 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300 rounded text-xs font-semibold">
                  FATAL GATE
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground">{rule.rubric}</p>
            <div className="flex bg-secondary p-1 rounded-lg gap-1">
              {options.map((val) => {
                const isSelected =
                  item.value !== null &&
                  item.value !== undefined &&
                  item.value !== '' &&
                  Number(item.value) === Number(val);
                return (
                  <button
                    key={val}
                    type="button"
                    onClick={() => handleNestedDynamicChange('Human_QA_Scores', rule.code, 'value', Number(val))}
                    className={`flex-1 py-1 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                      isSelected ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {val}
                  </button>
                );
              })}
            </div>
            <textarea
              rows={2}
              value={item.evidence || ''}
              onChange={(e) => handleNestedDynamicChange('Human_QA_Scores', rule.code, 'evidence', e.target.value)}
              placeholder="Supporting evidence / quote..."
              className="w-full px-2.5 py-1.5 border border-border bg-background rounded-md text-xs outline-none"
            />
          </div>
        );
      })}

      {v2QaSummary && (
        <div className="p-4.5 rounded-lg border border-border bg-card space-y-1.5 text-xs">
          <div className="flex justify-between font-semibold">
            <span>QA Cumulative Score</span>
            <span className="font-mono">
              {v2QaSummary.totalScore.toFixed(1)} / {v2QaSummary.maxScore.toFixed(1)}
            </span>
          </div>
          <div className="flex justify-between text-muted-foreground">
            <span>Answered: {v2QaSummary.answeredCount} / {v2QaSummary.totalCount}</span>
            <span className="font-bold">Band: {v2QaSummary.band}</span>
          </div>
          {v2QaSummary.fatalFlaw && (
            <div className="text-rose-600 font-semibold">
              Fatal gate triggered: {v2QaSummary.fatalCodes.join(', ')}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function LegacyQualityAndExtractionForm({
  isPoolC,
  qaRules,
  extractionRules,
  dynamicKeys,
  legacyQaBlocks,
  currentRow,
  handleNestedDynamicChange,
  handleDynamicChange,
}) {
  const getQABlock = (key) => {
    const match = key.match(/qa(\d+)/i);
    if (!match) return null;
    const numStr = match[1];
    return legacyQaBlocks.find((block) => {
      const title = block.title.toLowerCase();
      return (
        title.startsWith(numStr) ||
        title.startsWith(`qa${numStr}`) ||
        title.startsWith(`qa-${numStr}`) ||
        title.includes(` ${numStr}`) ||
        title.includes(`qa ${numStr}`)
      );
    });
  };

  return (
    <>
      {isPoolC && qaRules.length > 0 && (
        <div className="space-y-2.5">
          {qaRules.map((rule) => {
            const qaScores = currentRow.Human_QA_Scores || {};
            const item = qaScores[rule.code] || { value: null, evidence: '' };
            return (
              <div key={rule.code} className="bg-muted/30 p-3.5 rounded-lg border border-border space-y-2">
                <h4 className="text-xs font-semibold">{rule.code}: {rule.title || rule.label || ''}</h4>
                <div className="flex bg-secondary p-1 rounded-lg gap-1">
                  {['1.0', '0.5', '0.0'].map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => handleNestedDynamicChange('Human_QA_Scores', rule.code, 'value', Number(val))}
                      className={`flex-1 py-1 rounded-md text-xs font-semibold ${
                        Number(item.value) === Number(val) ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'
                      }`}
                    >
                      {val}
                    </button>
                  ))}
                </div>
                <textarea
                  rows={2}
                  value={item.evidence || ''}
                  onChange={(e) => handleNestedDynamicChange('Human_QA_Scores', rule.code, 'evidence', e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-border bg-background rounded-md text-xs"
                />
              </div>
            );
          })}
        </div>
      )}

      {isPoolC && extractionRules.length > 0 && (
        <div className="space-y-2.5">
          {extractionRules.map((rule) => {
            const extData = currentRow.Human_Extracted_Data || {};
            const item = extData[rule.json_key] || { value: '', evidence: '' };
            return (
              <div key={rule.json_key} className="bg-muted/30 p-3.5 rounded-lg border border-border space-y-2">
                <h4 className="text-xs font-semibold">{rule.label || rule.json_key}</h4>
                <input
                  type="text"
                  value={Array.isArray(item.value) ? item.value.join(', ') : item.value || ''}
                  onChange={(e) => handleNestedDynamicChange('Human_Extracted_Data', rule.json_key, 'value', e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-border bg-background rounded-md text-xs"
                />
                <textarea
                  rows={2}
                  value={item.evidence || ''}
                  onChange={(e) => handleNestedDynamicChange('Human_Extracted_Data', rule.json_key, 'evidence', e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-border bg-background rounded-md text-xs"
                />
              </div>
            );
          })}
        </div>
      )}

      {!isPoolC && dynamicKeys.length > 0 && (
        <div className="space-y-2.5">
          {dynamicKeys.map((key) => {
            const isQA = key.toLowerCase().startsWith('qa');
            const block = isQA ? getQABlock(key) : null;
            const item = currentRow[key] || { value: '', evidence: '' };
            return (
              <div key={key} className="bg-muted/30 p-3.5 rounded-lg border border-border space-y-2">
                <h4 className="text-xs font-semibold">{block ? block.title : key}</h4>
                <input
                  type="text"
                  value={item.value || ''}
                  onChange={(e) => handleDynamicChange(key, 'value', e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-border bg-background rounded-md text-xs"
                />
                <textarea
                  rows={2}
                  value={item.evidence || ''}
                  onChange={(e) => handleDynamicChange(key, 'evidence', e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-border bg-background rounded-md text-xs"
                />
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
