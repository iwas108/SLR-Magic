import React, { useRef, useState } from 'react';
import { themeTokens } from '@/ui/theme/tokens';
import type { SnowballDirection, SnowballSeedSummary } from '@/domain/snowballing/types';
import type { ImportFormat } from '@/domain/identification/types';

interface SnowballImportSectionProps {
  readonly selectedSeed: SnowballSeedSummary | null;
  readonly direction: SnowballDirection;
  readonly busy: boolean;
  readonly onDirectionChange: (dir: SnowballDirection) => void;
  readonly onImport: (input: {
    seedRecordId: string;
    direction: SnowballDirection;
    fileName: string;
    fileContent: string;
    format?: ImportFormat;
    notes?: string;
  }) => Promise<boolean>;
}

export function SnowballImportSection({
  selectedSeed,
  direction,
  busy,
  onDirectionChange,
  onImport,
}: SnowballImportSectionProps): React.ReactElement {
  const [fileName, setFileName] = useState('');
  const [fileContent, setFileContent] = useState('');
  const [notes, setNotes] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setFileContent(reader.result);
      }
    };
    reader.readAsText(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSeed || !fileContent.trim()) return;

    const success = await onImport({
      seedRecordId: selectedSeed.recordId,
      direction,
      fileName: fileName || (direction === 'BACKWARD' ? 'references.csv' : 'cited_by.csv'),
      fileContent,
      notes: notes.trim() || undefined,
    });

    if (success) {
      setFileContent('');
      setFileName('');
      setNotes('');
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div className={themeTokens.classes.surfaceCard}>
      <h2 className="text-base font-semibold tracking-tight text-[var(--text-primary)] mb-2">
        Execute Citation Import
      </h2>

      {!selectedSeed ? (
        <p className="text-sm text-[var(--text-secondary)]">
          Select an included study from the seeds list above to import backward
          references or forward citations.
        </p>
      ) : (
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="p-3 rounded bg-[var(--bg-subtle)] border border-[var(--border-default)]">
            <div className="text-xs font-semibold text-[var(--text-secondary)]">
              Target Seed Study
            </div>
            <div className="text-sm font-medium text-[var(--text-primary)] mt-0.5">
              {selectedSeed.title}
            </div>
            <div data-identifier="seed-meta" className="text-xs text-[var(--text-tertiary)] mt-0.5">
              {selectedSeed.authors} {selectedSeed.year ? `(${selectedSeed.year})` : ''}
              {selectedSeed.doi ? ` — DOI: ${selectedSeed.doi}` : ''}
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-[var(--text-secondary)] block mb-1">
              Snowball Direction
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label
                className={`flex items-start gap-3 p-3 rounded border cursor-pointer transition-colors ${
                  direction === 'BACKWARD'
                    ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)]'
                    : 'border-[var(--border-default)] hover:border-[var(--border-strong)]'
                }`}
              >
                <input
                  type="radio"
                  name="snowball-direction"
                  value="BACKWARD"
                  checked={direction === 'BACKWARD'}
                  onChange={() => onDirectionChange('BACKWARD')}
                  className="mt-0.5"
                />
                <div className="flex flex-col">
                  <span className="text-sm font-medium text-[var(--text-primary)]">
                    Backward (Reference Lists)
                  </span>
                  <span className="text-xs text-[var(--text-secondary)]">
                    Import papers cited by this study
                  </span>
                </div>
              </label>

              <label
                className={`flex items-start gap-3 p-3 rounded border cursor-pointer transition-colors ${
                  direction === 'FORWARD'
                    ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)]'
                    : 'border-[var(--border-default)] hover:border-[var(--border-strong)]'
                }`}
              >
                <input
                  type="radio"
                  name="snowball-direction"
                  value="FORWARD"
                  checked={direction === 'FORWARD'}
                  onChange={() => onDirectionChange('FORWARD')}
                  className="mt-0.5"
                />
                <div className="flex flex-col">
                  <span className="text-sm font-medium text-[var(--text-primary)]">
                    Forward (Cited-by / Citation Tracking)
                  </span>
                  <span className="text-xs text-[var(--text-secondary)]">
                    Import papers that cite this study
                  </span>
                </div>
              </label>
            </div>
          </div>

          <div>
            <label
              htmlFor="snowball-file-input"
              className="text-xs font-semibold text-[var(--text-secondary)] block mb-1"
            >
              Citation File (CSV, RIS, BibTeX)
            </label>
            <input
              id="snowball-file-input"
              ref={fileInputRef}
              type="file"
              accept=".csv,.ris,.bib,.txt"
              onChange={handleFileChange}
              className={`${themeTokens.classes.input} w-full text-xs`}
            />
          </div>

          <div>
            <label
              htmlFor="snowball-file-content"
              className="text-xs font-semibold text-[var(--text-secondary)] block mb-1"
            >
              Or Paste Citations / Raw Content
            </label>
            <textarea
              id="snowball-file-content"
              data-identifier="raw-input"
              rows={4}
              value={fileContent}
              onChange={(e) => setFileContent(e.target.value)}
              placeholder="Paste Scopus CSV, IEEE CSV, RIS records, or BibTeX entries..."
              className={`${themeTokens.classes.input} w-full font-mono text-xs`}
            />
          </div>

          <div>
            <label
              htmlFor="snowball-notes-input"
              className="text-xs font-semibold text-[var(--text-secondary)] block mb-1"
            >
              Provenance &amp; Iteration Notes (optional)
            </label>
            <input
              id="snowball-notes-input"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Scopus export retrieved 2026-10-18, query: REF(x)"
              className={`${themeTokens.classes.input} w-full text-xs`}
            />
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-[var(--border-subtle)]">
            <span className="text-xs text-[var(--text-tertiary)]">
              Automated deduplication against project records and seed citation graph.
            </span>
            <button
              type="submit"
              disabled={busy || !fileContent.trim()}
              className={themeTokens.classes.buttonPrimary}
            >
              {busy ? 'Importing...' : 'Import Citations'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
