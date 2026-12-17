import React from 'react';
import { FieldQuoteGroundingBox } from './QuoteAnchorsEditor';

export function Stage4CodebookForm({
  protocol,
  currentRow,
  quotes,
  handleExtractedChange,
  handleAddQuoteSpan,
  handleQuoteSpanChange,
  onJumpToPdf,
}) {
  const findQuoteForField = (fieldKey) => {
    const idx = quotes.findIndex((q) => q && q.fieldKey === fieldKey);
    return {
      idx,
      quote: idx >= 0 ? quotes[idx] : { fieldKey, pageNumber: 1, quoteText: '', verified: true },
    };
  };

  const upsertFieldQuote = (fieldKey, patch) => {
    const { idx, quote } = findQuoteForField(fieldKey);
    if (idx >= 0) {
      handleQuoteSpanChange(idx, patch);
    } else {
      handleAddQuoteSpan({ ...quote, ...patch, fieldKey, verified: true });
    }
  };

  const extracted = currentRow.Extracted || {};
  const fields = protocol.codebook?.fields || [];

  return (
    <div className="space-y-3">
      <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
        Dynamic Codebook Extraction ({fields.length} fields)
      </h3>

      {fields.map((field) => {
        const val = extracted[field.key];
        const needsQuote = field.type === 'quote_anchored_text' || field.requireQuoteGrounding === true;
        const { quote } = findQuoteForField(field.key);

        return (
          <div key={field.key} className="bg-muted/30 p-3.5 rounded-lg border border-border space-y-2.5">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-bold text-foreground">
                  {field.label}
                  {field.required !== false && <span className="text-rose-500 ml-1">*</span>}
                </h4>
                <span className="px-2 py-0.5 bg-secondary text-foreground rounded font-mono text-xs font-medium">
                  {field.type}
                </span>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">{field.description}</p>
            </div>

            {field.type === 'enum' && (
              Array.isArray(field.enumValues) && field.enumValues.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {field.enumValues.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => handleExtractedChange(field.key, opt)}
                      className={`px-2.5 py-1 rounded-md text-xs font-semibold border transition-all cursor-pointer ${
                        val === opt
                          ? 'bg-primary border-primary text-primary-foreground'
                          : 'bg-background border-border text-foreground hover:bg-secondary'
                      }`}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              ) : (
                <input
                  type="text"
                  value={typeof val === 'string' ? val : ''}
                  onChange={(e) => handleExtractedChange(field.key, e.target.value)}
                  placeholder={`Enter ${field.label}...`}
                  className="w-full px-2.5 py-1.5 border border-border bg-background rounded-md text-xs outline-none"
                />
              )
            )}

            {field.type === 'multi_enum' && (
              Array.isArray(field.enumValues) && field.enumValues.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {field.enumValues.map((opt) => {
                    const currentArr = Array.isArray(val) ? val : [];
                    const selected = currentArr.includes(opt);
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() =>
                          handleExtractedChange(
                            field.key,
                            selected ? currentArr.filter((x) => x !== opt) : [...currentArr, opt]
                          )
                        }
                        className={`px-2.5 py-1 rounded-md text-xs font-semibold border transition-all cursor-pointer ${
                          selected
                            ? 'bg-primary border-primary text-primary-foreground'
                            : 'bg-background border-border text-foreground hover:bg-secondary'
                        }`}
                      >
                        {selected ? '✓ ' : ''}
                        {opt}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <input
                  type="text"
                  value={Array.isArray(val) ? val.join(', ') : ''}
                  onChange={(e) =>
                    handleExtractedChange(
                      field.key,
                      e.target.value.split(',').map((s) => s.trim()).filter(Boolean)
                    )
                  }
                  placeholder="Comma-separated values..."
                  className="w-full px-2.5 py-1.5 border border-border bg-background rounded-md text-xs outline-none"
                />
              )
            )}

            {field.type === 'number_with_unit' && (
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  step="any"
                  value={val && typeof val === 'object' && 'value' in val ? val.value ?? '' : val ?? ''}
                  onChange={(e) => {
                    const num = e.target.value === '' ? '' : Number(e.target.value);
                    handleExtractedChange(
                      field.key,
                      num === '' ? '' : { value: num, unit: field.unit || '' }
                    );
                  }}
                  placeholder="Numeric value..."
                  className="flex-1 px-2.5 py-1.5 border border-border bg-background rounded-md text-xs outline-none font-mono"
                />
                {field.unit && (
                  <span className="px-2.5 py-1.5 bg-secondary border border-border rounded-md text-xs font-mono font-semibold text-muted-foreground">
                    {field.unit}
                  </span>
                )}
              </div>
            )}

            {field.type === 'boolean' && (
              <div className="grid grid-cols-2 gap-2">
                {[
                  { label: 'Yes (True)', value: true },
                  { label: 'No (False)', value: false },
                ].map((opt) => (
                  <button
                    key={String(opt.value)}
                    type="button"
                    onClick={() => handleExtractedChange(field.key, opt.value)}
                    className={`py-1.5 rounded-md text-xs font-semibold border transition-all cursor-pointer ${
                      val === opt.value
                        ? 'bg-primary border-primary text-primary-foreground'
                        : 'bg-background border-border text-foreground hover:bg-secondary'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            {(field.type === 'string' || field.type === 'quote_anchored_text') && (
              <input
                type="text"
                id={`cb-${field.key}`}
                value={typeof val === 'string' ? val : ''}
                onChange={(e) => handleExtractedChange(field.key, e.target.value)}
                placeholder={`Enter ${field.label}...`}
                className="w-full px-2.5 py-1.5 border border-border bg-background rounded-md text-xs outline-none"
              />
            )}

            {needsQuote && (
              <FieldQuoteGroundingBox
                fieldLabel={field.label}
                quote={quote}
                onPatchQuote={(patch) => upsertFieldQuote(field.key, patch)}
                onJumpToPdf={onJumpToPdf}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
