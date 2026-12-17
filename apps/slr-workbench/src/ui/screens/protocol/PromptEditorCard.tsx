'use client';

import React from 'react';
import { themeTokens } from '@/ui/theme/tokens';
import { Badge } from '@/ui/components/Badge';

export interface PromptEditorCardProps {
  readonly id: string;
  readonly testId: string;
  readonly label: string;
  readonly unitLabel?: string;
  readonly value: string;
  readonly isDraft: boolean;
  readonly rows?: number;
  readonly fileAccept?: string;
  readonly replaceButtonLabel?: string;
  readonly replaceInputTestId?: string;
  readonly badgeLabel?: string;
  readonly message?: {
    readonly type: 'error' | 'success';
    readonly text: string;
  } | null;
  readonly onFileUpload?: (file: File) => void;
  readonly onChange: (nextValue: string) => void;
}

export function PromptEditorCard({
  id,
  testId,
  label,
  unitLabel,
  value,
  isDraft,
  rows = 10,
  fileAccept = '.md,.txt',
  replaceButtonLabel,
  replaceInputTestId,
  badgeLabel,
  message,
  onFileUpload,
  onChange,
}: PromptEditorCardProps): React.ReactElement {
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>): void => {
    const file = e.target.files?.[0];
    if (file && onFileUpload) {
      onFileUpload(file);
    }
    e.target.value = '';
  };

  return (
    <div className={themeTokens.classes.surfaceCard}>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <label
          htmlFor={id}
          className="text-sm font-semibold text-[var(--text-primary)]"
        >
          {label}
        </label>
        <div className="flex items-center gap-2">
          {isDraft && replaceButtonLabel && onFileUpload && (
            <label
              className={`${themeTokens.classes.buttonSecondary} cursor-pointer inline-flex items-center gap-1.5 text-xs py-1 px-2`}
            >
              <span>{replaceButtonLabel}</span>
              <input
                type="file"
                accept={fileAccept}
                className="sr-only"
                data-testid={replaceInputTestId}
                onChange={handleFileChange}
              />
            </label>
          )}
          {badgeLabel && (
            <Badge variant="outline" className="text-xs" data-identifier="true">
              {badgeLabel}
            </Badge>
          )}
          <span className="text-xs font-mono text-[var(--text-secondary)]">
            {unitLabel ? `${unitLabel} · ` : ''}
            {value.length} chars
          </span>
        </div>
      </div>
      {message && (
        <div
          role={message.type === 'error' ? 'alert' : 'status'}
          data-testid={`${id}-message`}
          className={`text-xs px-3 py-1.5 rounded mb-2 border ${
            message.type === 'error'
              ? 'text-[var(--status-error-text)] bg-[var(--status-error-bg)] border-[var(--status-error-border)]'
              : 'text-[var(--status-include-text)] bg-[var(--status-include-bg)] border-[var(--status-include-border)]'
          }`}
        >
          {message.text}
        </div>
      )}
      <textarea
        id={id}
        data-testid={testId}
        data-identifier="true"
        rows={rows}
        readOnly={!isDraft}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`${themeTokens.classes.input} font-mono text-xs leading-relaxed ${
          isDraft ? 'bg-[var(--bg-surface)]' : 'bg-[var(--bg-subtle)]'
        }`}
      />
    </div>
  );
}
