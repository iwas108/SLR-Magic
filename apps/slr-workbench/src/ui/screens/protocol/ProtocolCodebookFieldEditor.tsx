'use client';

import React, { useState } from 'react';
import type {
  Codebook,
  CodebookField,
  CodebookFieldType,
} from '@/domain/protocol/codebook-types';
import { themeTokens } from '@/ui/theme/tokens';

export interface ProtocolCodebookFieldEditorProps {
  readonly codebook: Codebook;
  readonly onUpdateCodebook: (next: Codebook) => void;
  readonly onFieldCreated?: (fieldId: string) => void;
}

export function ProtocolCodebookFieldEditor({
  codebook,
  onUpdateCodebook,
  onFieldCreated,
}: ProtocolCodebookFieldEditorProps): React.ReactElement {
  const [open, setOpen] = useState(false);
  const [fieldId, setFieldId] = useState('');
  const [section, setSection] = useState('Findings');
  const [rq, setRq] = useState('RQ1');
  const [fieldType, setFieldType] = useState<CodebookFieldType>('single_choice');
  const [question, setQuestion] = useState('');
  const [initialCode, setInitialCode] = useState('primary');
  const [initialLabel, setInitialLabel] = useState('Primary option');
  const [initialDef, setInitialDef] = useState('Default option definition');
  const [error, setError] = useState<string | null>(null);

  const handleCreateField = (e: React.FormEvent): void => {
    e.preventDefault();
    const cleanId = fieldId
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, '_')
      .replace(/^_+|_+$/g, '');
    if (!cleanId) {
      setError('Field ID is required (letters, digits, underscores).');
      return;
    }
    if (codebook.fields.some((f) => f.id === cleanId)) {
      setError(`Field "${cleanId}" already exists.`);
      return;
    }
    if (!question.trim() || !section.trim()) {
      setError('Section and extraction question are required.');
      return;
    }

    let nextField: CodebookField;
    if (fieldType === 'single_choice' || fieldType === 'multi_choice') {
      const cCode = initialCode.trim() || 'opt1';
      const cLabel = initialLabel.trim() || 'Primary option';
      if (cCode === cLabel) {
        setError('Code identifier and human label must differ.');
        return;
      }
      nextField = {
        id: cleanId,
        section: section.trim(),
        rq: rq.trim() || 'RQ1',
        type: fieldType,
        question: question.trim(),
        codes: [{ code: cCode, label: cLabel, definition: initialDef.trim() || cLabel }],
      };
    } else if (fieldType === 'boolean' || fieldType === 'free_text' || fieldType === 'numeric') {
      nextField = {
        id: cleanId,
        section: section.trim(),
        rq: rq.trim() || 'RQ1',
        type: fieldType,
        question: question.trim(),
      };
    } else {
      nextField = {
        id: cleanId,
        section: section.trim(),
        rq: rq.trim() || 'RQ1',
        type: fieldType,
        question: question.trim(),
        item_fields: {
          value_text: { type: 'text', definition: 'Extracted value' },
          evidence_quote: { type: 'evidence_ref', definition: 'Verbatim [Page N] quote' },
        },
      };
    }

    setError(null);
    onUpdateCodebook({ ...codebook, fields: [...codebook.fields, nextField] });
    onFieldCreated?.(cleanId);
    setFieldId('');
    setQuestion('');
    setOpen(false);
  };

  if (!open) {
    return (
      <button
        type="button"
        data-testid="open-add-codebook-field"
        onClick={() => setOpen(true)}
        className={themeTokens.classes.buttonSecondary}
      >
        Add Codebook Field
      </button>
    );
  }

  return (
    <form
      onSubmit={handleCreateField}
      className="rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] p-4 space-y-3 text-xs w-full"
    >
      <div className="flex items-center justify-between">
        <span className="font-semibold text-[var(--text-primary)]">Add Typed Codebook Field</span>
        <button type="button" onClick={() => setOpen(false)} className={themeTokens.classes.buttonSecondary}>
          Cancel
        </button>
      </div>
      {error && (
        <div role="alert" className="rounded border border-[var(--status-error-border)] bg-[var(--status-error-bg)] p-2 text-[var(--status-error-text)]">
          {error}
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
        <div>
          <label htmlFor="cb-new-id" className="block font-medium mb-1">Field ID</label>
          <input id="cb-new-id" type="text" value={fieldId} onChange={(e) => setFieldId(e.target.value)} placeholder="e.g. biomarker_class" className={`${themeTokens.classes.input} font-mono`} required />
        </div>
        <div>
          <label htmlFor="cb-new-section" className="block font-medium mb-1">Section</label>
          <input id="cb-new-section" type="text" value={section} onChange={(e) => setSection(e.target.value)} className={themeTokens.classes.input} required />
        </div>
        <div>
          <label htmlFor="cb-new-rq" className="block font-medium mb-1">Research Question</label>
          <input id="cb-new-rq" type="text" value={rq} onChange={(e) => setRq(e.target.value)} className={themeTokens.classes.input} />
        </div>
        <div>
          <label htmlFor="cb-new-type" className="block font-medium mb-1">Field Type</label>
          <select id="cb-new-type" value={fieldType} onChange={(e) => setFieldType(e.target.value as CodebookFieldType)} className={themeTokens.classes.input}>
            <option value="single_choice">Single choice</option>
            <option value="multi_choice">Multi choice</option>
            <option value="item_list">Item list</option>
            <option value="measurement">Measurement</option>
            <option value="boolean">Boolean (Yes / No / NR)</option>
            <option value="numeric">Numeric (+ optional unit)</option>
            <option value="free_text">Free text</option>
          </select>
        </div>
      </div>
      <div>
        <label htmlFor="cb-new-question" className="block font-medium mb-1">Extraction Question</label>
        <input id="cb-new-question" type="text" value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="What should the coder extract for this field?" className={themeTokens.classes.input} required />
      </div>
      {(fieldType === 'single_choice' || fieldType === 'multi_choice') && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label htmlFor="cb-new-code" className="block font-medium mb-1">Starter Code</label>
            <input id="cb-new-code" type="text" value={initialCode} onChange={(e) => setInitialCode(e.target.value)} className={`${themeTokens.classes.input} font-mono`} />
          </div>
          <div>
            <label htmlFor="cb-new-label" className="block font-medium mb-1">Starter Label</label>
            <input id="cb-new-label" type="text" value={initialLabel} onChange={(e) => setInitialLabel(e.target.value)} className={themeTokens.classes.input} />
          </div>
          <div>
            <label htmlFor="cb-new-def" className="block font-medium mb-1">Starter Definition</label>
            <input id="cb-new-def" type="text" value={initialDef} onChange={(e) => setInitialDef(e.target.value)} className={themeTokens.classes.input} />
          </div>
        </div>
      )}
      <div className="flex justify-end">
        <button type="submit" className={themeTokens.classes.buttonPrimary}>Save Field</button>
      </div>
    </form>
  );
}
