'use client';

import React from 'react';
import { AlertTriangle, Save, X } from 'lucide-react';
import type { HumanMigrationPaperReport } from '@/domain/coding/human-coding-migration';
import type {
  CodingDerivedVariables,
  CodingRecordEntity,
  CodingValidationFlag,
  CodingValidationStatus,
} from '@/domain/coding/types';
import type { CodebookDef } from '@/domain/coding/validate';
import { Button } from '@/ui/components/Button';
import { StatusBadge } from '@/ui/primitives/StatusBadge';
import { formatEnumLabel } from '@/ui/lib/enum-labels';
import { CodingDerivedVariablesCard } from './CodingDerivedVariablesCard';
import { CodingFlagsSummary } from './CodingFlagsSummary';
import { CodingIncompleteSaveWarning } from './CodingIncompleteSaveWarning';
import type { PreSaveIncompleteWarning } from './coding-save-feedback';

export function CodingFieldsHeader({
  codingRecord,
  activeCodebook,
  hideAiForBlindMode,
  coreFieldsOnly = false,
  isHumanRecord,
  validationStatus,
  showFlags,
  incompleteFlags = [],
  derived,
  savedIncompleteDraft,
  onLoadSavedDraft,
  onSelectFlag,
  migrationReport,
  onOpenMigration,
  coreFieldsCount = 5,
}: {
  readonly codingRecord: CodingRecordEntity | null;
  readonly activeCodebook: CodebookDef;
  readonly hideAiForBlindMode: boolean;
  readonly coreFieldsOnly?: boolean;
  readonly isHumanRecord: boolean;
  readonly validationStatus?: CodingValidationStatus;
  readonly showFlags: readonly CodingValidationFlag[];
  readonly incompleteFlags?: readonly CodingValidationFlag[];
  readonly derived: CodingDerivedVariables | null;
  readonly savedIncompleteDraft?: CodingRecordEntity | null;
  readonly onLoadSavedDraft?: () => void;
  readonly onSelectFlag?: (flag: CodingValidationFlag, occurrenceIndex: number) => void;
  readonly migrationReport?: HumanMigrationPaperReport | null;
  readonly onOpenMigration?: () => void;
  readonly coreFieldsCount?: number;
}): React.ReactElement {
  return (
    <>
      <div className="flex items-center justify-between gap-3 pb-3 border-b border-default">
        <div>
          <h2 className="text-sm font-semibold text-primary">Stage 4 Data Extraction</h2>
          <p className="text-xs text-muted">
            {codingRecord && !hideAiForBlindMode
              ? codingRecord.protocolVersionId
                ? `Protocol version ${codingRecord.codebookVersion} · ${activeCodebook.fields?.length ?? 0} fields`
                : 'protocol version not recorded'
              : `Codebook ${activeCodebook.version ?? ''} · ${activeCodebook.fields?.length ?? 0} fields`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {codingRecord && (!hideAiForBlindMode || isHumanRecord) && (
            <span className="text-xs font-mono text-muted">
              {isHumanRecord ? 'Human (researcher)' : `AI (${codingRecord.coderId})`}
            </span>
          )}
          {validationStatus && (
            <StatusBadge
              status={
                validationStatus === 'VALID'
                  ? 'include'
                  : validationStatus === 'VALID_WITH_FLAGS' || validationStatus === 'INCOMPLETE'
                    ? 'needs_review'
                    : 'exclude'
              }
              label={formatEnumLabel(validationStatus)}
            />
          )}
        </div>
      </div>

      {coreFieldsOnly && (
        <div className="p-2.5 rounded border border-accent/40 bg-subtle text-xs text-secondary">
          <strong className="text-primary">Independent core-field blind check:</strong> Showing only the {coreFieldsCount} core fields (AI coding hidden). Saving records an INCOMPLETE blind coding for agreement only and does not replace the paper&apos;s coding of record.
        </div>
      )}

      {savedIncompleteDraft && !hideAiForBlindMode && onLoadSavedDraft && (
        <div
          data-testid="coding-incomplete-draft-banner"
          className="p-3 rounded border border-status-review-border bg-status-review-bg text-status-review-fg flex items-center justify-between gap-3 text-xs"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              An incomplete human draft is saved for this paper, so the active coding remains AI until completed.
            </span>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            data-testid="coding-load-saved-draft-btn"
            onClick={onLoadSavedDraft}
            className="h-7 text-xs shrink-0"
          >
            Load saved draft
          </Button>
        </div>
      )}

      {migrationReport && migrationReport.needsAction && (
        <div className="p-3 rounded border border-status-review-border bg-status-review-bg/20 flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-status-review-fg">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              Saved human coding has {migrationReport.exactMappings.length} exact mapping(s) and{' '}
              {migrationReport.unmappedItems.length} unmapped item(s) for codebook {activeCodebook.version}.
            </span>
          </div>
          {onOpenMigration && (
            <Button type="button" size="sm" variant="outline" onClick={onOpenMigration} className="h-7 text-xs shrink-0">
              Review migration
            </Button>
          )}
        </div>
      )}

      {derived && !(codingRecord && !codingRecord.protocolVersionId) && (
        <CodingDerivedVariablesCard derived={derived} codebook={activeCodebook} />
      )}

      <CodingFlagsSummary
        incompleteFlags={incompleteFlags}
        showFlags={showFlags}
        onSelectFlag={onSelectFlag}
      />
    </>
  );
}

export function CodingFieldsFooter({
  shortId,
  dirty,
  isSaving,
  disabled,
  disabledReason,
  saveError,
  onDismissSaveError,
  incompleteSaveWarning,
  onFixFirstMissing,
  onDismissIncompleteSaveWarning,
  onSave,
  queueIndex,
  queueTotal,
  onPrevPaper,
  onNextPaper,
}: {
  readonly shortId: string;
  readonly dirty: boolean;
  readonly isSaving?: boolean;
  readonly disabled: boolean;
  readonly disabledReason?: string;
  readonly saveError?: string | null;
  readonly onDismissSaveError?: () => void;
  readonly incompleteSaveWarning?: PreSaveIncompleteWarning | null;
  readonly onFixFirstMissing?: () => void;
  readonly onDismissIncompleteSaveWarning?: () => void;
  readonly onSave: () => void;
  readonly queueIndex?: number;
  readonly queueTotal?: number;
  readonly onPrevPaper?: () => void;
  readonly onNextPaper?: () => void;
}): React.ReactElement {
  return (
    <div className="shrink-0">
      {incompleteSaveWarning && onDismissIncompleteSaveWarning && (
        <CodingIncompleteSaveWarning
          warning={incompleteSaveWarning}
          onFixFirstMissing={onFixFirstMissing}
          onCancel={onDismissIncompleteSaveWarning}
        />
      )}

      {saveError && (
        <div
          role="alert"
          data-testid="coding-save-error-banner"
          className="px-3 py-2 border-t border-status-error-border bg-status-error-bg text-xs text-status-error-text flex items-start justify-between gap-2"
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <span data-identifier="true" className="break-words">
              {saveError}
            </span>
          </div>
          {onDismissSaveError && (
            <button
              type="button"
              aria-label="Dismiss save error"
              onClick={onDismissSaveError}
              className="p-0.5 rounded text-status-error-text hover:opacity-80 shrink-0 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      <div
        data-testid="coding-fields-footer"
        className="p-3 border-t border-default bg-subtle flex flex-wrap items-center justify-between gap-2 select-none"
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted min-w-0">
          <span>
            Paper ID: <strong data-identifier="true" className="font-mono text-primary">{shortId}</strong>
          </span>
          {dirty && (
            <span className="text-status-review-fg font-medium whitespace-nowrap">
              &bull; Unsaved human edits
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 ml-auto">
          {queueTotal !== undefined && queueTotal > 1 && queueIndex !== undefined && (
            <div className="flex items-center gap-1 mr-1">
              <Button type="button" size="sm" variant="outline" disabled={!onPrevPaper || queueIndex <= 0}
                onClick={onPrevPaper} title="Previous paper (Alt+Up)" className="h-8 px-2 text-xs">
                Prev
              </Button>
              <span className="font-mono text-xs text-muted px-1">
                {queueIndex + 1}/{queueTotal}
              </span>
              <Button type="button" size="sm" variant="outline" disabled={!onNextPaper || queueIndex >= queueTotal - 1}
                onClick={onNextPaper} title="Next paper (Alt+Down)" className="h-8 px-2 text-xs">
                Next
              </Button>
            </div>
          )}
          <Button
            size="sm"
            disabled={disabled}
            title={disabled ? disabledReason : 'Save Human Review (Ctrl+S)'}
            onClick={onSave}
            className="text-xs h-8 gap-1.5 font-semibold shrink-0"
          >
            <Save className="h-3.5 w-3.5" />
            <span>{isSaving ? 'Saving...' : dirty ? 'Save Human Review *' : 'Save Human Review'}</span>
            <span className="hidden 2xl:inline font-mono text-xs ml-0.5">(Ctrl+S)</span>
          </Button>
        </div>
      </div>
    </div>
  );
}
