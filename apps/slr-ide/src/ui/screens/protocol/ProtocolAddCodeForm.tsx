'use client';

import React, { useState } from 'react';
import { themeTokens } from '@/ui/theme/tokens';

export interface ProtocolAddCodeFormProps {
  readonly fieldId: string;
  readonly onAddCode: (code: string, label: string, definition: string) => void;
}

export function ProtocolAddCodeForm({
  fieldId,
  onAddCode,
}: ProtocolAddCodeFormProps): React.ReactElement {
  const [newCode, setNewCode] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [newDefinition, setNewDefinition] = useState('');

  const handleSubmit = (e: React.FormEvent): void => {
    e.preventDefault();
    if (!newCode.trim() || !newLabel.trim()) return;
    onAddCode(
      newCode.trim().toUpperCase(),
      newLabel.trim(),
      newDefinition.trim() || newLabel.trim()
    );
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
        <label htmlFor="add-code-key" className={themeTokens.classes.label}>
          New code ID
        </label>
        <input
          id="add-code-key"
          type="text"
          placeholder="e.g. AQUACULTURE"
          value={newCode}
          onChange={(e) => setNewCode(e.target.value)}
          className={themeTokens.classes.input}
        />
      </div>
      <div>
        <label htmlFor="add-code-label" className={themeTokens.classes.label}>
          Code label
        </label>
        <input
          id="add-code-label"
          type="text"
          placeholder="Short label"
          value={newLabel}
          onChange={(e) => setNewLabel(e.target.value)}
          className={themeTokens.classes.input}
        />
      </div>
      <div>
        <label htmlFor="add-code-def" className={themeTokens.classes.label}>
          Definition
        </label>
        <input
          id="add-code-def"
          type="text"
          placeholder="Clear inclusion rule"
          value={newDefinition}
          onChange={(e) => setNewDefinition(e.target.value)}
          className={themeTokens.classes.input}
        />
      </div>
      <div>
        <button type="submit" className={themeTokens.classes.buttonSecondary}>
          Add code to {fieldId}
        </button>
      </div>
    </form>
  );
}
