'use client';

import React from 'react';
import type { CodebookField } from '@/domain/protocol/codebook-types';
import { themeTokens } from '@/ui/theme/tokens';
import { ProtocolAddCodeForm } from './ProtocolAddCodeForm';

export function CodebookFieldInspectorCard({
  activeField,
  isDraft,
  canDeleteField,
  onDeleteField,
  onAddCode,
  onDeleteCode,
}: {
  readonly activeField: CodebookField;
  readonly isDraft: boolean;
  readonly canDeleteField: boolean;
  readonly onDeleteField: (fieldId: string) => void;
  readonly onAddCode: (code: string, label: string, definition: string) => void;
  readonly onDeleteCode: (codeKey: string) => void;
}): React.ReactElement {
  return (
    <div className={`${themeTokens.classes.surfaceCard} flex flex-col gap-4`}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-default)] pb-3">
        <div>
          <span className="font-mono text-sm font-semibold">{activeField.id}</span>{' '}
          <span className="text-xs text-[var(--text-secondary)]">
            [{activeField.section} · {activeField.rq} · {activeField.type}]
          </span>
          <p className="text-sm font-medium mt-1">{activeField.question}</p>
        </div>
        {isDraft && canDeleteField && (
          <button
            type="button"
            onClick={() => onDeleteField(activeField.id)}
            className="px-2 py-1 rounded border border-[var(--status-error-border)] text-xs text-[var(--status-error-text)]"
          >
            Delete Field
          </button>
        )}
      </div>

      {activeField.codes && activeField.codes.length > 0 && (
        <div className="overflow-x-auto border border-[var(--border-default)] rounded">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                <th className="py-2 px-3 w-36">Code</th>
                <th className="py-2 px-3 w-56">Label</th>
                <th className="py-2 px-3">Definition</th>
                {isDraft && <th className="py-2 px-3 w-20 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-default)]">
              {activeField.codes.map((c) => (
                <tr key={c.code}>
                  <td className="py-2 px-3 font-mono font-semibold">{c.code}</td>
                  <td className="py-2 px-3 font-medium">{c.label}</td>
                  <td className="py-2 px-3 text-[var(--text-secondary)] readable-measure">{c.definition}</td>
                  {isDraft && (
                    <td className="py-2 px-3 text-right">
                      <button
                        type="button"
                        disabled={(activeField.codes?.length ?? 0) <= 1}
                        onClick={() => onDeleteCode(c.code)}
                        className="px-2 py-0.5 rounded border border-[var(--status-error-border)] text-xs text-[var(--status-error-text)] disabled:opacity-40"
                      >
                        Delete
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {activeField.item_fields && (
        <div className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            Item sub-fields
          </h3>
          <ul className="text-sm flex flex-col gap-1.5">
            {Object.entries(activeField.item_fields).map(([key, sub]) => (
              <li key={key} className="font-mono text-xs">
                <strong>{key}</strong> ({sub.type})
                {sub.definition ? ` — ${sub.definition}` : ''}
                {sub.codes ? ` [${sub.codes.map((c) => c.code).join(', ')}]` : ''}
              </li>
            ))}
          </ul>
        </div>
      )}

      {isDraft && (activeField.type === 'single_choice' || activeField.type === 'multi_choice') && (
        <ProtocolAddCodeForm
          fieldId={activeField.id}
          existingCodes={(activeField.codes ?? []).map((c) => c.code)}
          onAddCode={onAddCode}
        />
      )}
    </div>
  );
}
