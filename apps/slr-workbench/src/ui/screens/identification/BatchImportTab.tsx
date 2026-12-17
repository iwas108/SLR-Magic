'use client';

import React, { useEffect, useRef, useState } from 'react';
import type { CsvColumnMapping } from '@/domain/identification/csv-parser';
import type { SearchEntry } from '@/domain/identification/types';
import { themeTokens } from '@/ui/theme/tokens';
import { BatchColumnMappingPreview } from './BatchColumnMappingPreview';
import type {
  ImportBatchInputUiDto,
  ImportFilePreviewUiDto,
} from '@/ui/types';

export interface BatchImportTabProps {
  readonly searches: readonly SearchEntry[];
  readonly preview: ImportFilePreviewUiDto | null;
  readonly busy: boolean;
  readonly onPreviewFile: (
    fileName: string,
    fileContent: string
  ) => Promise<ImportFilePreviewUiDto | null>;
  readonly onImportBatch: (input: ImportBatchInputUiDto) => Promise<boolean>;
  readonly onClearPreview?: () => void;
}

export function BatchImportTab({
  searches,
  preview,
  busy,
  onPreviewFile,
  onImportBatch,
  onClearPreview,
}: BatchImportTabProps): React.ReactElement {
  const [selectedSearchId, setSelectedSearchId] = useState(
    searches[0]?.id ?? ''
  );
  const [fileName, setFileName] = useState('scopus-export.csv');
  const [fileContent, setFileContent] = useState('');
  const [customMapping, setCustomMapping] = useState<Partial<CsvColumnMapping>>(
    {}
  );
  const [automationRemovedCount, setAutomationRemovedCount] = useState('0');
  const [automationRemovedReason, setAutomationRemovedReason] = useState('');
  const [otherRemovedCount, setOtherRemovedCount] = useState('0');
  const [otherRemovedReason, setOtherRemovedReason] = useState('');
  const [notes, setNotes] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!selectedSearchId && searches.length > 0) {
      setSelectedSearchId(searches[0]!.id);
    }
  }, [searches, selectedSearchId]);

  useEffect(() => {
    if (preview) {
      setCustomMapping(preview.suggestedMapping);
    }
  }, [preview]);

  const handleFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ): Promise<void> => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setFileName(file.name);
    setFileContent(text);
    await onPreviewFile(file.name, text);
  };

  const handleCommit = async (): Promise<void> => {
    if (!selectedSearchId || !fileContent.trim()) return;
    const autoCount = Number.parseInt(automationRemovedCount, 10);
    const otherCount = Number.parseInt(otherRemovedCount, 10);
    const ok = await onImportBatch({
      searchId: selectedSearchId,
      fileName,
      fileContent,
      format: preview?.detectedFormat,
      columnMapping: customMapping,
      automationRemovedCount: Number.isNaN(autoCount) ? 0 : autoCount,
      automationRemovedReason,
      otherRemovedCount: Number.isNaN(otherCount) ? 0 : otherCount,
      otherRemovedReason,
      notes,
    });
    if (ok) {
      setFileContent('');
      setAutomationRemovedCount('0');
      setAutomationRemovedReason('');
      setOtherRemovedCount('0');
      setOtherRemovedReason('');
      setNotes('');
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  if (searches.length === 0) {
    return (
      <div className="p-5 rounded border border-[var(--border-default)] bg-[var(--bg-surface)] text-sm text-[var(--text-secondary)]">
        Create at least one PRISMA-S Search Entry in the Search Log tab before
        importing a bibliographic file.
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="p-5 rounded border border-[var(--border-default)] bg-[var(--bg-surface)] flex flex-col gap-4">
        <h3 className="text-sm font-semibold">
          Import Bibliographic File (Scopus CSV, IEEE CSV, CAB CSV, Zotero CSV,
          Generic CSV, RIS, BibTeX)
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <label className="flex flex-col gap-1 text-xs font-medium">
            Target Search Entry
            <select
              aria-label="Target Search Entry"
              value={selectedSearchId}
              onChange={(e) => setSelectedSearchId(e.target.value)}
              className={themeTokens.classes.input}
            >
              {searches.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.sourceDb} — {s.searchArm} ({s.searchDate})
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium">
            File Name
            <input
              type="text"
              aria-label="Import File Name"
              value={fileName}
              onChange={(e) => setFileName(e.target.value)}
              className={themeTokens.classes.input}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium">
            Load File from Disk
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.ris,.bib,.txt"
              onChange={(e) => void handleFileUpload(e)}
              className={`${themeTokens.classes.input} py-1`}
            />
          </label>
        </div>

        <label className="flex flex-col gap-1 text-xs font-medium">
          Raw File Content (CSV, RIS, or BibTeX)
          <textarea
            rows={6}
            aria-label="Raw File Content"
            value={fileContent}
            onChange={(e) => {
              setFileContent(e.target.value);
              if (preview && onClearPreview) onClearPreview();
            }}
            className={`${themeTokens.classes.input} font-mono text-xs`}
            placeholder="Paste CSV, RIS, or BibTeX content here or choose a file above..."
          />
        </label>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <label className="flex flex-col gap-1 text-xs font-medium">
            Pre-Import Automation Removed Count
            <input
              type="number"
              min={0}
              value={automationRemovedCount}
              onChange={(e) => setAutomationRemovedCount(e.target.value)}
              className={themeTokens.classes.input}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium">
            Automation Removal Reason
            <input
              type="text"
              value={automationRemovedReason}
              onChange={(e) => setAutomationRemovedReason(e.target.value)}
              className={themeTokens.classes.input}
              placeholder="e.g. Conference proceedings / Retracted items excluded"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium">
            Other Pre-Import Removed Count
            <input
              type="number"
              min={0}
              value={otherRemovedCount}
              onChange={(e) => setOtherRemovedCount(e.target.value)}
              className={themeTokens.classes.input}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium">
            Other Removal Reason
            <input
              type="text"
              value={otherRemovedReason}
              onChange={(e) => setOtherRemovedReason(e.target.value)}
              className={themeTokens.classes.input}
              placeholder="e.g. Non-English or inaccessible pre-filter"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium">
            Batch Notes
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className={themeTokens.classes.input}
              placeholder="Optional import batch notes"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3">
          <button
            type="button"
            disabled={busy || !fileContent.trim()}
            onClick={() => void onPreviewFile(fileName, fileContent)}
            className={themeTokens.classes.buttonSecondary}
          >
            Preview File &amp; Detect Columns
          </button>
          <button
            type="button"
            disabled={busy || !fileContent.trim()}
            onClick={() => void handleCommit()}
            className={themeTokens.classes.buttonPrimary}
          >
            Commit Import Batch
          </button>
        </div>
      </div>

      {preview && (
        <BatchColumnMappingPreview
          preview={preview}
          customMapping={customMapping}
          onChangeMapping={setCustomMapping}
        />
      )}
    </div>
  );
}
