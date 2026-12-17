'use client';

import React, { useState } from 'react';
import type { ConsistencyRule } from '@slr-magic/contracts';
import type { Codebook } from '@/domain/protocol/codebook-types';
import { validateCodebook } from '@/domain/protocol/codebook-types';
import { computeCodebookSha256 } from '@/domain/protocol/protocol-version';
import { themeTokens } from '@/ui/theme/tokens';
import { ProtocolCodebookFieldEditor } from './ProtocolCodebookFieldEditor';
import { CodebookFieldInspectorCard } from './CodebookFieldInspectorCard';
import { ProtocolConsistencyRulesCard } from './ProtocolConsistencyRulesCard';

export interface ProtocolCodebookTabProps {
  readonly isDraft: boolean;
  readonly codebook: Codebook;
  readonly renderedCodebookBlock: string;
  readonly consistencyRules?: ReadonlyArray<ConsistencyRule>;
  readonly onChangeCodebook: (updated: Codebook) => void;
  readonly onChangeConsistencyRules?: (rules: ReadonlyArray<ConsistencyRule>) => void;
}

export function ProtocolCodebookTab({
  isDraft,
  codebook,
  renderedCodebookBlock,
  consistencyRules = [],
  onChangeCodebook,
  onChangeConsistencyRules,
}: ProtocolCodebookTabProps): React.ReactElement {
  const [selectedFieldId, setSelectedFieldId] = useState<string>(codebook.fields[0]?.id ?? '');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>): void => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const rawText = typeof reader.result === 'string' ? reader.result : '';
        const parsed = JSON.parse(rawText.replace(/\r\n/g, '\n')) as Codebook;
        const validation = validateCodebook(parsed);
        if (!validation.ok) {
          setUploadError(`Codebook validation failed: ${validation.error}`);
          setUploadSuccess(null);
          return;
        }
        const sha = computeCodebookSha256(parsed);
        setUploadError(null);
        setUploadSuccess(`Loaded codebook "${parsed.codebook_id}" (v${parsed.version}) — SHA-256: ${sha.slice(0, 16)}…`);
        onChangeCodebook({ ...parsed, content_sha256: sha });
      } catch (err: unknown) {
        setUploadError(`Failed to parse JSON: ${err instanceof Error ? err.message : String(err)}`);
        setUploadSuccess(null);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const activeField = codebook.fields.find((f) => f.id === selectedFieldId) ?? codebook.fields[0] ?? null;

  const commitCodebook = (next: Codebook): void => {
    onChangeCodebook({ ...next, content_sha256: computeCodebookSha256(next) });
  };

  const handleAddCode = (code: string, label: string, definition: string): void => {
    if (!activeField) return;
    commitCodebook({
      ...codebook,
      fields: codebook.fields.map((field) =>
        field.id !== activeField.id ? field : { ...field, codes: [...(field.codes ?? []), { code, label, definition }] }
      ),
    });
  };

  const handleDeleteCode = (codeKey: string): void => {
    if (!activeField || !activeField.codes || activeField.codes.length <= 1) return;
    commitCodebook({
      ...codebook,
      fields: codebook.fields.map((field) =>
        field.id !== activeField.id ? field : { ...field, codes: (field.codes ?? []).filter((c) => c.code !== codeKey) }
      ),
    });
  };

  const handleDeleteField = (fieldId: string): void => {
    if (codebook.fields.length <= 1) return;
    const remaining = codebook.fields.filter((f) => f.id !== fieldId);
    commitCodebook({ ...codebook, fields: remaining });
    setSelectedFieldId(remaining[0]?.id ?? '');
  };

  return (
    <div className="flex flex-col gap-6">
      <section aria-label="Codebook overview and unit of analysis" className={`${themeTokens.classes.surfaceCard} flex flex-col gap-3`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold">Stage 4 Codebook ({codebook.codebook_id})</h2>
            <p className="text-xs font-mono text-[var(--text-secondary)]">
              Version: {codebook.version} · Fields: {codebook.fields.length} · Derived variables: {codebook.derived_variables?.length ?? 0}
            </p>
          </div>
          <span className="font-mono text-xs text-[var(--text-secondary)]">Codebook SHA-256: {codebook.content_sha256 ?? '—'}</span>
        </div>
        {isDraft ? (
          <div className="flex flex-col gap-1">
            <label htmlFor="cb-unit-analysis" className={themeTokens.classes.label}>Unit of analysis</label>
            <input id="cb-unit-analysis" type="text" value={codebook.unit_of_analysis} onChange={(e) => commitCodebook({ ...codebook, unit_of_analysis: e.target.value })} className={themeTokens.classes.input} />
          </div>
        ) : (
          <p className="text-sm text-[var(--text-secondary)] readable-measure"><strong>Unit of analysis:</strong> {codebook.unit_of_analysis}</p>
        )}
        <ul className="list-disc pl-5 text-xs text-[var(--text-secondary)] flex flex-col gap-1 readable-measure">
          {codebook.global_rules.map((rule) => <li key={rule}>{rule}</li>)}
        </ul>
        {isDraft && (
          <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-[var(--border-default)]">
            <ProtocolCodebookFieldEditor codebook={codebook} onUpdateCodebook={commitCodebook} onFieldCreated={(id) => setSelectedFieldId(id)} />
            <label className={`${themeTokens.classes.buttonSecondary} cursor-pointer inline-flex items-center gap-2 text-xs`}>
              <span>Replace codebook from JSON file</span>
              <input type="file" accept=".json" className="sr-only" data-testid="replace-codebook-file-input" onChange={handleFileUpload} />
            </label>
            {uploadError && <div role="alert" data-testid="codebook-upload-error" className="text-xs text-[var(--status-error-text)] bg-[var(--status-error-bg)] border border-[var(--status-error-border)] px-3 py-1.5 rounded">{uploadError}</div>}
            {uploadSuccess && <div role="status" data-testid="codebook-upload-success" className="text-xs text-[var(--status-include-text)] bg-[var(--status-include-bg)] border border-[var(--status-include-border)] px-3 py-1.5 rounded">{uploadSuccess}</div>}
          </div>
        )}
      </section>

      <section aria-labelledby="codebook-fields-heading" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 id="codebook-fields-heading" className="text-base font-semibold">Codebook Fields ({codebook.fields.length})</h2>
            <p className="text-sm text-[var(--text-secondary)]">Select a field to inspect its codes, sub-fields, and consistency rules.</p>
          </div>
          <div className="w-80">
            <label htmlFor="codebook-field-selector" className={themeTokens.classes.label}>Inspect field</label>
            <select id="codebook-field-selector" value={activeField?.id ?? ''} onChange={(e) => setSelectedFieldId(e.target.value)} className={themeTokens.classes.input}>
              {codebook.fields.map((field, idx) => (
                <option key={field.id} value={field.id}>{idx + 1}. {field.id} ({field.section} · {field.type})</option>
              ))}
            </select>
          </div>
        </div>

        {activeField && (
          <CodebookFieldInspectorCard
            activeField={activeField}
            isDraft={isDraft}
            canDeleteField={codebook.fields.length > 1}
            onDeleteField={handleDeleteField}
            onAddCode={handleAddCode}
            onDeleteCode={handleDeleteCode}
          />
        )}
      </section>

      <ProtocolConsistencyRulesCard
        rules={consistencyRules}
        isDraft={isDraft}
        onChangeRules={(next) => onChangeConsistencyRules?.(next)}
      />

      <section className={themeTokens.classes.surfaceCard}>
        <h3 className="text-sm font-semibold mb-2">Rendered Prompt Block (&#123;&#123;codebook_rendered&#125;&#125;)</h3>
        <pre className="p-3 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] font-mono text-xs overflow-x-auto max-h-72 whitespace-pre-wrap">{renderedCodebookBlock}</pre>
      </section>
    </div>
  );
}
