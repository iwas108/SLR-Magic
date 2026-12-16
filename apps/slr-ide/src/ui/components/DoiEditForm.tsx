'use client';

import React from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/ui/components/Button';
import { Input } from '@/ui/components/Input';

export interface DoiEditFormProps {
  readonly doiInput: string;
  readonly setDoiInput: (val: string) => void;
  readonly busy: boolean;
  readonly onSave: (checkUnpaywall: boolean) => Promise<boolean>;
  readonly onCancel: () => void;
  readonly showSaveAndCheckUnpaywall: boolean;
}

export function DoiEditForm({
  doiInput,
  setDoiInput,
  busy,
  onSave,
  onCancel,
  showSaveAndCheckUnpaywall,
}: DoiEditFormProps): React.ReactElement {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void onSave(false);
      }}
      className="space-y-2 pt-2 border-t border-default/40"
    >
      <div className="flex flex-col gap-1">
        <label className="text-xs font-medium text-secondary">
          Enter DOI or URL (e.g. 10.1016/... or https://...):
        </label>
        <Input
          type="text"
          value={doiInput}
          onChange={(e) => setDoiInput(e.target.value)}
          placeholder="10.1016/j.compag.2026..."
          className="h-7 text-xs font-mono bg-surface"
          autoFocus
          data-testid="doi-input-field"
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="submit"
          size="sm"
          disabled={busy}
          className="h-6 text-xs px-2.5 gap-1"
          data-testid="save-doi-btn"
        >
          {busy && <Loader2 className="h-3 w-3 animate-spin" />}
          <span>Save DOI</span>
        </Button>

        {showSaveAndCheckUnpaywall && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy || !doiInput.trim()}
            onClick={() => void onSave(true)}
            className="h-6 text-xs px-2.5 gap-1 bg-surface"
            title="Save DOI and immediately search Unpaywall for open-access PDF"
            data-testid="save-and-check-unpaywall-btn"
          >
            <span>Save & Check Unpaywall</span>
          </Button>
        )}

        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={onCancel}
          className="h-6 text-xs px-2"
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}
