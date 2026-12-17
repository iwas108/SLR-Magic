'use client';

import React from 'react';
import type { CsvColumnMapping } from '@/domain/identification/csv-parser';
import { StatusBadge } from '@/ui/primitives/StatusBadge';
import { themeTokens } from '@/ui/theme/tokens';
import type { ImportFilePreviewUiDto } from '@/ui/types';

const MAPPING_FIELDS: ReadonlyArray<{
  readonly key: keyof CsvColumnMapping;
  readonly label: string;
}> = [
  { key: 'title', label: 'Title (Required)' },
  { key: 'authors', label: 'Authors' },
  { key: 'year', label: 'Year' },
  { key: 'doi', label: 'DOI' },
  { key: 'abstract', label: 'Abstract' },
  { key: 'venue', label: 'Venue / Journal' },
  { key: 'authorKeywords', label: 'Author Keywords' },
  { key: 'indexTerms', label: 'Index Terms / Keywords' },
  { key: 'documentType', label: 'Document Type' },
  { key: 'dbRecordId', label: 'Database Record ID (EID / AR)' },
  { key: 'citationCount', label: 'Citation Count' },
];

export interface BatchColumnMappingPreviewProps {
  readonly preview: ImportFilePreviewUiDto;
  readonly customMapping: Partial<CsvColumnMapping>;
  readonly onChangeMapping: React.Dispatch<React.SetStateAction<Partial<CsvColumnMapping>>>;
}

export function BatchColumnMappingPreview({
  preview,
  customMapping,
  onChangeMapping,
}: BatchColumnMappingPreviewProps): React.ReactElement {
  return (
    <div className="p-5 rounded border border-[var(--border-default)] bg-[var(--bg-surface)] flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h4 className="text-sm font-semibold">Import Preview</h4>
          <StatusBadge status="include" label={preview.detectedFormat} />
          <span className="text-xs font-mono text-[var(--text-secondary)]">
            Rows: {preview.totalRows} | SHA-256: {preview.fileSha256.slice(0, 16)}…
          </span>
        </div>
        {preview.duplicateBatches.length > 0 && (
          <StatusBadge
            status="needs_review"
            label={`Warning: SHA-256 already imported (${preview.duplicateBatches.length}x)`}
          />
        )}
      </div>

      {preview.detectedFormat !== 'RIS' && preview.detectedFormat !== 'BIBTEX' && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {MAPPING_FIELDS.map((field) => (
            <label key={field.key} className="flex flex-col gap-1 text-xs font-medium">
              {field.label}
              <select
                value={customMapping[field.key] ?? ''}
                onChange={(e) =>
                  onChangeMapping((prev) => ({
                    ...prev,
                    [field.key]: e.target.value || null,
                  }))
                }
                className={themeTokens.classes.input}
              >
                <option value="">(Unmapped)</option>
                {preview.headers.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
