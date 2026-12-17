'use client';

import React, { useState } from 'react';
import type { ConsistencyRule } from '@slr-magic/contracts';
import { themeTokens } from '@/ui/theme/tokens';

export interface ProtocolConsistencyRulesCardProps {
  readonly rules: ReadonlyArray<ConsistencyRule>;
  readonly isDraft: boolean;
  readonly onChangeRules: (next: ReadonlyArray<ConsistencyRule>) => void;
}

export function ProtocolConsistencyRulesCard({
  rules,
  isDraft,
  onChangeRules,
}: ProtocolConsistencyRulesCardProps): React.ReactElement {
  const [ruleId, setRuleId] = useState('');
  const [description, setDescription] = useState('');
  const [expression, setExpression] = useState('');
  const [severity, setSeverity] = useState<'ERROR' | 'WARNING'>('WARNING');
  const [formError, setFormError] = useState<string | null>(null);

  const handleAdd = (e: React.FormEvent): void => {
    e.preventDefault();
    const id = ruleId.trim();
    const expr = expression.trim();
    if (!id || !expr) {
      setFormError('Rule ID and expression are required.');
      return;
    }
    if (rules.some((r) => r.id.toLowerCase() === id.toLowerCase())) {
      setFormError(`Duplicate rule ID "${id}".`);
      return;
    }
    setFormError(null);
    onChangeRules([
      ...rules,
      { id, description: description.trim() || expr, expression: expr, severity },
    ]);
    setRuleId('');
    setDescription('');
    setExpression('');
    setSeverity('WARNING');
  };

  return (
    <section className={`${themeTokens.classes.surfaceCard} flex flex-col gap-3`}>
      <div>
        <h3 className="text-sm font-semibold">Consistency Rules ({rules.length})</h3>
        <p className="text-xs text-[var(--text-secondary)]">
          Propositional Stage 4 checks (e.g. <code>IF field_a == &apos;YES&apos; THEN field_b != &apos;NR&apos;</code> or <code>not (a == &apos;X&apos; and b == &apos;Y&apos;)</code>).
        </p>
      </div>
      {rules.length === 0 ? (
        <p className="text-xs text-[var(--text-secondary)]">No protocol consistency rules defined.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {rules.map((r) => (
            <li key={r.id} className="p-2.5 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] flex items-center justify-between gap-3 text-xs">
              <div className="min-w-0">
                <span className="font-mono font-semibold">{r.id}</span>{' '}
                <span className="text-[var(--text-secondary)]">({r.severity ?? 'WARNING'})</span>
                <div className="font-mono text-[11px] break-all mt-0.5">{r.expression}</div>
                {r.description && <div className="text-[var(--text-secondary)] mt-0.5">{r.description}</div>}
              </div>
              {isDraft && (
                <button
                  type="button"
                  onClick={() => onChangeRules(rules.filter((item) => item.id !== r.id))}
                  className={themeTokens.classes.buttonSecondary}
                >
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {isDraft && (
        <form onSubmit={handleAdd} className="grid grid-cols-1 md:grid-cols-5 gap-2 items-end pt-2 border-t border-[var(--border-default)]">
          <input value={ruleId} onChange={(e) => setRuleId(e.target.value)} placeholder="Rule ID (e.g. R1)" className={themeTokens.classes.input} />
          <input value={expression} onChange={(e) => setExpression(e.target.value)} placeholder="Expression" className={`${themeTokens.classes.input} md:col-span-2 font-mono`} />
          <select value={severity} onChange={(e) => setSeverity(e.target.value as 'ERROR' | 'WARNING')} className={themeTokens.classes.input}>
            <option value="WARNING">WARNING</option>
            <option value="ERROR">ERROR</option>
          </select>
          <button type="submit" className={themeTokens.classes.buttonSecondary}>Add rule</button>
          <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Description (optional)" className={`${themeTokens.classes.input} md:col-span-5`} />
          {formError && <p className="text-xs text-[var(--status-error-text)] md:col-span-5">{formError}</p>}
        </form>
      )}
    </section>
  );
}
