'use client';

import React, { useState } from 'react';
import { themeTokens } from '@/ui/theme/tokens';

export interface ProtocolAddCodeFormProps {
  readonly fieldId: string;
  readonly existingCodes?: ReadonlyArray<string>;
  readonly onAddCode: (code: string, label: string, definition: string) => void;
}

export function ProtocolAddCodeForm({
  fieldId,
  existingCodes = [],
  onAddCode,
}: ProtocolAddCodeFormProps): React.ReactElement {
  const [newCode, setNewCode] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [newDefinition, setNewDefinition] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent): void => {
    e.preventDefault();
    const normalized = newCode.trim().toUpperCase();
    if (!normalized || !newLabel.trim()) {
      setError('Code ID and label are required.');
      return;
    }
    if (existingCodes.some((c) => c.toUpperCase() === normalized)) {
      setError(`Duplicate code ID "${normalized}" already exists in ${fieldId}.`);
      return;
    }
    setError(null);
    onAddCode(normalized, newLabel.trim(), newDefinition.trim() || newLabel.trim());
    setNewCode('');
    setNewLabel('');
    setNewDefinition('');
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="pt-3 border-t border-[var(--border-default)] grid grid-cols-1 md:grid-cols-4 gap-3 items-end"
    >
      <div>
        <label htmlFor="add-code-key" className={themeTokens.classes.label}>New code ID</label>
        <input id="add-code-key" type="text" placeholder="e.g. AQUACULTURE" value={newCode} onChange={(e) => setNewCode(e.target.value)} className={themeTokens.classes.input} />
      </div>
      <div>
        <label htmlFor="add-code-label" className={themeTokens.classes.label}>Code label</label>
        <input id="add-code-label" type="text" placeholder="Short label" value={newLabel} onChange={(e) => setNewLabel(e.target.value)} className={themeTokens.classes.input} />
      </div>
      <div>
        <label htmlFor="add-code-def" className={themeTokens.classes.label}>Definition</label>
        <input id="add-code-def" type="text" placeholder="Clear inclusion rule" value={newDefinition} onChange={(e) => setNewDefinition(e.target.value)} className={themeTokens.classes.input} />
      </div>
      <div>
        <button type="submit" className={themeTokens.classes.buttonSecondary}>Add code to {fieldId}</button>
      </div>
      {error && <p role="alert" className="text-xs text-[var(--status-error-text)] md:col-span-4">{error}</p>}
    </form>
  );
}
