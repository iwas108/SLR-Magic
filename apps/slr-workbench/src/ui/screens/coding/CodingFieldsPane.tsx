'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import type { ConsistencyRule } from '@slr-magic/contracts';
import { evaluateCodingPayload } from '@/domain/coding/evaluate';
import { addNewEvidenceToField, linkExistingEvidenceToField, unlinkEvidenceFromField, updateEvidenceItem } from '@/domain/coding/evidence-helpers';
import { countDraftContent } from '@/domain/coding/parse-stage4-text';
import { assembleFullTextForPrompt } from '@/domain/fulltext/fulltext-rules';
import { resolveCoreFieldIds } from '@/domain/validation/independent-core-check';
import { isStage4FieldItemList, type CodingRecordEntity, type CodingRole, type CodingValidationFlag, type Stage4FieldItemList, type Stage4FieldMeasurement, type Stage4ItemListItem, type Stage4Payload } from '@/domain/coding/types';
import type { CodebookDef, CodebookFieldDef } from '@/domain/coding/validate';
import type { HumanMigrationPaperReport } from '@/domain/coding/human-coding-migration';
import type { PdfHighlightSpan } from '@/ui/components/PdfCanvasViewer';
import { toast } from '@/ui/components/Sonner';
import { useWorkbenchMode } from '@/ui/lib/workbench-mode';
import { resolveFlagNavigationTarget, scrollToFlagTarget } from './coding-flag-navigation';
import { checkPreSaveIncompleteWarning, resolveDisplayedValidation, type PreSaveIncompleteWarning } from './coding-save-feedback';
import { CodingFieldCard } from './CodingFieldCard';
import { CodingFieldsFooter, CodingFieldsHeader } from './CodingFieldsHeader';
import { CodingItemListCard } from './CodingItemListCard';
import { CodingJsonImportDrawer } from './CodingJsonImportDrawer';
import { CodingMeasurementCard } from './CodingMeasurementCard';
import { CodingSectionList } from './CodingSectionList';
import type { CodingWorkbenchItem } from './types';
import { cloneStage4Payload, downloadCodingDraftJson } from './coding-draft-json';
import { useCodingShortcuts } from './useCodingShortcuts';
import { useUnsavedBlindCoreSync } from './useUnsavedBlindCoreSync';

export interface CodingFieldsPaneProps {
  readonly projectId?: string; readonly isIndependentCoreRecord?: boolean; readonly item: CodingWorkbenchItem | null;
  readonly codebook: CodebookDef; readonly consistencyRules?: readonly ConsistencyRule[]; readonly maxQuoteWords?: number; readonly hideAiForBlindMode?: boolean;
  readonly coreFieldsOnly?: boolean; readonly blindHumanRecord?: CodingRecordEntity | null;
  readonly savedIncompleteDraft?: CodingRecordEntity | null; readonly migrationReport?: HumanMigrationPaperReport | null;
  readonly onOpenMigration?: () => void;
  readonly onSaveReview?: (recordId: string, payload: Stage4Payload, importedFromJson?: { readonly sha256: string }, options?: { readonly rejectIncomplete?: boolean; readonly codingRole?: CodingRole }) => void;
  readonly onOpenAmend?: (fieldId: string, fromCode: string, otherText?: string) => void;
  readonly onJumpToPage?: (pageNum: number) => void; readonly onShowInPdf?: (highlight: PdfHighlightSpan) => void;
  readonly onRevealEvidenceInReader?: (evidenceId: string) => void;
  readonly isSaving?: boolean; readonly saveError?: string | null;
  readonly onDismissSaveError?: () => void; readonly onDirtyChange?: (dirty: boolean) => void;
  readonly openImportNonce?: number; readonly exportDraftNonce?: number;
  readonly pendingCiteRequest?: { readonly fieldId: string; readonly quote: string; readonly pageNumber: number; readonly nonce: number } | null;
  readonly queueIndex?: number; readonly queueTotal?: number; readonly onPrevPaper?: () => void; readonly onNextPaper?: () => void;
}

export function CodingFieldsPane(props: CodingFieldsPaneProps): React.ReactElement {
  const { isReadOnly } = useWorkbenchMode();
  const {
    projectId, isIndependentCoreRecord = false, item, codebook, consistencyRules, maxQuoteWords = 50,
    hideAiForBlindMode = false, coreFieldsOnly = false, blindHumanRecord, savedIncompleteDraft = null,
    migrationReport, onOpenMigration, onSaveReview, onOpenAmend, onJumpToPage, onShowInPdf,
    onRevealEvidenceInReader, isSaving, saveError, onDismissSaveError, onDirtyChange,
    openImportNonce = 0, exportDraftNonce = 0, pendingCiteRequest, queueIndex, queueTotal, onPrevPaper, onNextPaper,
  } = props;
  const codingRecord = coreFieldsOnly ? (blindHumanRecord ?? null) : (item?.codingRecord ?? null);
  const isHumanRecord = codingRecord?.coderType === 'HUMAN';
  const effectiveHideAi = coreFieldsOnly ? true : hideAiForBlindMode;

  const [draftPayload, setDraftPayload] = useState<Stage4Payload>(() =>
    effectiveHideAi && !isHumanRecord ? { evidence: [], fields: {} } : cloneStage4Payload(codingRecord?.payload)
  );
  const [dirty, setDirty] = useState(false);
  useUnsavedBlindCoreSync({ projectId, recordId: item?.record.id ?? null, dirty, active: coreFieldsOnly || (effectiveHideAi && isIndependentCoreRecord) });
  const [importOpen, setImportOpen] = useState(false);
  const [importedSha256, setImportedSha256] = useState<string | null>(null);
  const [incompleteSaveWarning, setIncompleteSaveWarning] = useState<PreSaveIncompleteWarning | null>(null);
  const [collapsedSections, setCollapsedSections] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => { if (openImportNonce > 0 && !isReadOnly) setImportOpen(true); }, [openImportNonce, isReadOnly]);
  const lastCiteNonceRef = useRef(0);
  useEffect(() => {
    if (!pendingCiteRequest || pendingCiteRequest.nonce === lastCiteNonceRef.current || isReadOnly) return;
    lastCiteNonceRef.current = pendingCiteRequest.nonce;
    const fDef = (codebook.fields ?? []).find((f) => f.id === pendingCiteRequest.fieldId);
    setDraftPayload((prev) => addNewEvidenceToField(prev, pendingCiteRequest.fieldId, undefined, { quote: pendingCiteRequest.quote, location: `Page ${pendingCiteRequest.pageNumber}` }, fDef?.type).payload);
    setDirty(true);
    toast.success(`Added quote from Page ${pendingCiteRequest.pageNumber} to ${pendingCiteRequest.fieldId}.`);
  }, [pendingCiteRequest, isReadOnly, codebook.fields]);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const codingRecordRef = useRef(codingRecord); codingRecordRef.current = codingRecord;
  const dirtyRef = useRef(dirty); dirtyRef.current = dirty;
  const prevResetRef = useRef({ recordId: item?.record.id ?? null, codingRecordId: codingRecord?.id ?? null, effectiveHideAi, coreFieldsOnly });

  useEffect(() => {
    const recordId = item?.record.id ?? null; const codingRecordId = codingRecord?.id ?? null; const prev = prevResetRef.current;
    const recordChanged = prev.recordId !== recordId; const modeChanged = prev.effectiveHideAi !== effectiveHideAi || prev.coreFieldsOnly !== coreFieldsOnly;
    if (!recordChanged && !modeChanged && prev.codingRecordId === codingRecordId) return;
    prevResetRef.current = { recordId, codingRecordId, effectiveHideAi, coreFieldsOnly };
    if (!recordChanged && !modeChanged && dirtyRef.current && !isHumanRecord) return;
    setImportOpen(false); setImportedSha256(null); setIncompleteSaveWarning(null);
    setDraftPayload(effectiveHideAi && !isHumanRecord ? { evidence: [], fields: {} } : cloneStage4Payload(codingRecordRef.current?.payload));
    setDirty(false);
  }, [item?.record.id, codingRecord?.id, effectiveHideAi, coreFieldsOnly, isHumanRecord]);

  const activeCodebook = useMemo<CodebookDef>(() => {
    const base = item?.codebook ?? codebook;
    return { ...base, version: isHumanRecord ? (codingRecord?.codebookVersion ?? base.version ?? '1.0.0') : (base.version ?? codingRecord?.codebookVersion ?? '1.0.0') };
  }, [item, codebook, codingRecord, isHumanRecord]);

  const fullText = useMemo(
    () => (importOpen ? assembleFullTextForPrompt((item?.pages ?? []).map((p) => ({ pageNumber: p.pageNumber, textRaw: p.text }))) : ''),
    [importOpen, item?.pages]
  );

  const liveEval = useMemo(() => {
    try {
      return evaluateCodingPayload({
        payload: draftPayload, codebook: activeCodebook, fullText: '', maxQuoteWords, verifyQuotes: false, allowIncomplete: true, consistencyRules,
      });
    } catch { return null; }
  }, [draftPayload, activeCodebook, maxQuoteWords, consistencyRules]);

  const validation = useMemo(
    () => resolveDisplayedValidation({ codingRecord, liveValidation: liveEval?.validation, draftPayload, dirty, hideAiForBlindMode: effectiveHideAi, isHumanRecord }),
    [codingRecord, liveEval?.validation, draftPayload, dirty, effectiveHideAi, isHumanRecord]
  );

  const isActionDisabled =
    isReadOnly || !item || Boolean(isSaving) || (codingRecord !== null && !codingRecord.protocolVersionId);

  const handleSave = useCallback(() => {
    if (!item || isSaving || (codingRecord !== null && !codingRecord.protocolVersionId)) return;
    const warning = checkPreSaveIncompleteWarning({
      liveValidation: liveEval?.validation, incompleteSubfields: liveEval?.incompleteSubfields, coreFieldsOnly, hideAiForBlindMode: effectiveHideAi,
    });
    if (warning) { setIncompleteSaveWarning(warning); return; }
    setIncompleteSaveWarning(null);
    onSaveReview?.(item.record.id, draftPayload, importedSha256 ? { sha256: importedSha256 } : undefined, {
      rejectIncomplete: !coreFieldsOnly && !effectiveHideAi,
      codingRole: coreFieldsOnly ? 'BLIND_CORE_CHECK' : 'FULL_REVIEW',
    });
  }, [item, isSaving, codingRecord, liveEval, coreFieldsOnly, effectiveHideAi, onSaveReview, draftPayload, importedSha256]);

  const handleExportJson = useCallback(() => {
    if (item) downloadCodingDraftJson(item.record.id, draftPayload);
  }, [item, draftPayload]);
  useEffect(() => { if (exportDraftNonce > 0) handleExportJson(); }, [exportDraftNonce, handleExportJson]);

  useCodingShortcuts({
    canSave: !isActionDisabled, canImportJson: !isActionDisabled, canExportJson: Boolean(item), isImportOpen: importOpen,
    onSave: handleSave, onOpenImportJson: () => setImportOpen(true), onCloseImportJson: () => setImportOpen(false), onExportJson: handleExportJson,
    onPrevPaper, onNextPaper,
  });

  const referenceCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const entry of Object.values(draftPayload.fields ?? {})) {
      if (!entry) continue;
      if (isStage4FieldItemList(entry)) {
        for (const row of entry.items) for (const eid of row.evidence_ids ?? []) map[eid] = (map[eid] ?? 0) + 1;
      } else {
        for (const eid of entry.evidence_ids ?? []) map[eid] = (map[eid] ?? 0) + 1;
      }
    }
    return map;
  }, [draftPayload.fields]);

  if (!item) return <div className="p-8 text-center text-sm text-muted">Select a paper to review and assign codebook variables.</div>;

  const updateDraft = (next: Stage4Payload) => { if (isReadOnly) return; setDraftPayload(next); setDirty(true); setIncompleteSaveWarning(null); };
  const handleLoadSavedDraft = () => {
    if (!savedIncompleteDraft?.payload) return;
    setDraftPayload(cloneStage4Payload(savedIncompleteDraft.payload)); setDirty(true); setIncompleteSaveWarning(null); onDismissSaveError?.();
  };
  const handleSelectFlag = (flag: CodingValidationFlag, occurrenceIndex: number) => {
    const target = resolveFlagNavigationTarget(flag, draftPayload, occurrenceIndex);
    if (target.fieldId) {
      const fSec = activeCodebook.fields?.find((f) => f.id === target.fieldId)?.section?.trim() || 'General';
      setCollapsedSections((prev) => { if (!prev.has(fSec)) return prev; const n = new Set(prev); n.delete(fSec); return n; });
    }
    if (scrollToFlagTarget(scrollContainerRef.current, target)) return;
    if (target.evidenceId && onRevealEvidenceInReader) {
      onRevealEvidenceInReader(target.evidenceId);
      toast.info(coreFieldsOnly && target.fieldId ? `Field '${target.fieldId}' is hidden in Independent core check — opened quote ${target.evidenceId} in Evidence tab.` : `Opened quote ${target.evidenceId} in the Evidence tab.`);
      return;
    }
    if (target.fieldId) {
      toast.info(coreFieldsOnly ? `Field '${target.fieldId}' is hidden in Independent core check — switch queue filter to All to edit it.` : `Could not locate field '${target.fieldId}' on screen.`);
    }
  };

  const handleCodeChange = (fieldDef: CodebookFieldDef, code: string) => {
    const prev = draftPayload.fields[fieldDef.id] ?? { codes: [], evidence_ids: [] };
    const prevCodes = 'codes' in prev ? (prev.codes as string[]) : [];
    const nextCodes = fieldDef.type === 'single_choice'
      ? (prevCodes.includes(code) ? [] : [code])
      : (prevCodes.includes(code) ? prevCodes.filter((c) => c !== code) : [...prevCodes, code]);
    updateDraft({ ...draftPayload, fields: { ...draftPayload.fields, [fieldDef.id]: { ...prev, codes: nextCodes } } });
  };

  const handleOtherTextChange = (fieldId: string, val: string) => {
    const prev = draftPayload.fields[fieldId] ?? { codes: [], evidence_ids: [] };
    updateDraft({ ...draftPayload, fields: { ...draftPayload.fields, [fieldId]: { ...prev, other_text: val } } });
  };

  const handleItemListChange = (fieldId: string, status: 'CODED' | 'NR', nextItems: Stage4ItemListItem[]) => {
    const existing = draftPayload.fields[fieldId];
    const prevField: Stage4FieldItemList = existing && isStage4FieldItemList(existing) ? existing : { status, items: [] };
    updateDraft({ ...draftPayload, fields: { ...draftPayload.fields, [fieldId]: { ...prevField, status, items: nextItems } } });
  };

  const hardwareEntry = draftPayload.fields?.['hardware_units'];
  const hardwareItems: readonly Stage4ItemListItem[] =
    hardwareEntry && isStage4FieldItemList(hardwareEntry) ? hardwareEntry.items : [];
  const derived = liveEval?.derived ?? (isHumanRecord ? codingRecord?.derived : null) ?? null;
  const allEvidence = draftPayload.evidence ?? [];
  const allFlags = validation?.flags ?? [];
  const showFlags = allFlags.filter((f) => f.rule !== 'INCOMPLETE_REQUIRED_SUBFIELD');
  const coreSet = resolveCoreFieldIds(activeCodebook);
  const incompleteFlags = !effectiveHideAi || isHumanRecord
    ? allFlags.filter((f) => f.rule === 'INCOMPLETE_REQUIRED_SUBFIELD' && (!coreFieldsOnly || coreSet.includes(f.fieldId ?? '')))
    : [];
  const disabledReason = codingRecord !== null && !codingRecord.protocolVersionId ? 'Cannot save: protocol version not recorded' : undefined;
  const visibleFields = (activeCodebook.fields ?? []).filter((f) => !coreFieldsOnly || coreSet.includes(f.id));

  return (
    <section aria-label="Codebook Fields" className="flex flex-col h-full overflow-hidden bg-surface">
      <div ref={scrollContainerRef} className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
        <CodingFieldsHeader
          codingRecord={codingRecord} activeCodebook={activeCodebook} hideAiForBlindMode={effectiveHideAi}
          coreFieldsOnly={coreFieldsOnly} coreFieldsCount={coreSet.length} isHumanRecord={isHumanRecord} validationStatus={validation?.status}
          showFlags={showFlags} incompleteFlags={incompleteFlags} derived={derived}
          savedIncompleteDraft={!dirty ? savedIncompleteDraft : null}
          onLoadSavedDraft={handleLoadSavedDraft} onSelectFlag={handleSelectFlag}
          migrationReport={migrationReport} onOpenMigration={onOpenMigration}
        />
        {codingRecord && !codingRecord.protocolVersionId ? (
          <div className="p-4 rounded border border-status-warning-border bg-status-warning-bg/10 space-y-2">
            <div className="text-xs font-semibold text-status-warning-text">protocol version not recorded</div>
            <pre aria-label="Raw Coding Payload" className="p-3 rounded bg-surface border border-default text-xs font-mono overflow-x-auto whitespace-pre-wrap break-words max-h-96">
              {JSON.stringify(codingRecord.payload, null, 2)}
            </pre>
          </div>
        ) : (
          <CodingSectionList
            fields={visibleFields}
            draftFields={draftPayload.fields ?? {}}
            collapsedSections={collapsedSections}
            onToggleSection={(sec) => setCollapsedSections((prev) => { const n = new Set(prev); if (n.has(sec)) n.delete(sec); else n.add(sec); return n; })}
            renderField={(fieldDef) => {
              const fieldEntry = draftPayload.fields?.[fieldDef.id];
              const aiFieldEntry = codingRecord?.payload?.fields?.[fieldDef.id];
              const showPdfFn = onShowInPdf ? (ev: (typeof allEvidence)[number]) => onShowInPdf({ pageNumber: ev.page ?? 1, quote: ev.quote, criterionCode: 'CODING', criterionLabel: `Evidence ${ev.id}${ev.location ? `: ${ev.location}` : ''}` }) : undefined;
              if (fieldDef.type === 'item_list') {
                return <CodingItemListCard
                  key={fieldDef.id} fieldDef={fieldDef} codebook={activeCodebook}
                  fieldEntry={fieldEntry && isStage4FieldItemList(fieldEntry) ? fieldEntry : undefined}
                  items={fieldEntry && 'items' in fieldEntry ? (fieldEntry.items as Stage4ItemListItem[]) : []}
                  aiItems={aiFieldEntry && 'items' in aiFieldEntry ? (aiFieldEntry.items as Stage4ItemListItem[]) : []}
                  hardwareItems={hardwareItems} derived={derived} allEvidence={allEvidence} referenceCounts={referenceCounts}
                  hideAiForBlindMode={effectiveHideAi && !isHumanRecord} readOnly={isReadOnly}
                  onStatusChange={(status, nextItems) => handleItemListChange(fieldDef.id, status, nextItems)}
                  onAddNewQuote={(idx) => updateDraft(addNewEvidenceToField(draftPayload, fieldDef.id, idx, undefined, fieldDef.type).payload)}
                  onLinkExistingQuote={(idx, eid) => updateDraft(linkExistingEvidenceToField(draftPayload, eid, fieldDef.id, idx, fieldDef.type))}
                  onUnlinkQuote={(idx, eid) => updateDraft(unlinkEvidenceFromField(draftPayload, eid, fieldDef.id, idx, fieldDef.type))}
                  onUpdateQuote={(eid, patch) => updateDraft(updateEvidenceItem(draftPayload, eid, patch))}
                  onJumpToPage={onJumpToPage} onShowInPdf={showPdfFn}
                />;
              }
              const scalarQuoteProps = {
                allEvidence, referenceCounts, hideAiForBlindMode: effectiveHideAi && !isHumanRecord,
                onAddNewQuote: () => updateDraft(addNewEvidenceToField(draftPayload, fieldDef.id, undefined, undefined, fieldDef.type).payload),
                onLinkExistingQuote: (eid: string) => updateDraft(linkExistingEvidenceToField(draftPayload, eid, fieldDef.id, undefined, fieldDef.type)),
                onUnlinkQuote: (eid: string) => updateDraft(unlinkEvidenceFromField(draftPayload, eid, fieldDef.id, undefined, fieldDef.type)),
                onUpdateQuote: (eid: string, patch: { readonly quote?: string; readonly location?: string }) => updateDraft(updateEvidenceItem(draftPayload, eid, patch)),
                onJumpToPage, onShowInPdf: showPdfFn,
              };
              if (fieldDef.type === 'measurement' || fieldDef.id === 'trial_duration') {
                return <CodingMeasurementCard key={fieldDef.id} fieldDef={fieldDef} {...scalarQuoteProps} readOnly={isReadOnly}
                  fieldEntry={fieldEntry as Stage4FieldMeasurement} aiFieldEntry={aiFieldEntry as Stage4FieldMeasurement}
                  onChange={(next) => updateDraft({ ...draftPayload, fields: { ...draftPayload.fields, [fieldDef.id]: next } })} />;
              }
              return <CodingFieldCard key={fieldDef.id} fieldDef={fieldDef} fieldEntry={fieldEntry} aiFieldEntry={aiFieldEntry} {...scalarQuoteProps} readOnly={isReadOnly}
                onCodeChange={handleCodeChange} onOtherTextChange={handleOtherTextChange}
                onScalarChange={(next) => updateDraft({ ...draftPayload, fields: { ...draftPayload.fields, [fieldDef.id]: next } })}
                onOpenAmend={isReadOnly ? undefined : onOpenAmend} />;
            }}
          />
        )}
      </div>

      {isReadOnly ? (
        <div className="border-t border-default bg-subtle px-4 py-2.5 text-xs text-muted shrink-0">
          Read-Only Archive — Stage 4 coding fields are locked for inspection.
        </div>
      ) : (
        <>
          <CodingFieldsFooter shortId={item.record.id.length > 12 ? item.record.id.slice(-8) : item.record.id} dirty={dirty} isSaving={isSaving} disabled={isActionDisabled} disabledReason={disabledReason} saveError={saveError} onDismissSaveError={onDismissSaveError} incompleteSaveWarning={incompleteSaveWarning} onDismissIncompleteSaveWarning={() => setIncompleteSaveWarning(null)} onFixFirstMissing={incompleteSaveWarning?.missingFlags[0] ? () => handleSelectFlag(incompleteSaveWarning.missingFlags[0]!, 0) : undefined} onSave={handleSave} queueIndex={queueIndex} queueTotal={queueTotal} onPrevPaper={onPrevPaper} onNextPaper={onNextPaper} />
          <CodingJsonImportDrawer open={importOpen} codebook={activeCodebook} consistencyRules={consistencyRules} fullText={fullText} existingDraftCounts={countDraftContent(draftPayload)} onClose={() => setImportOpen(false)} onImport={(nextPayload, sha256, summary) => { setDraftPayload(nextPayload); setDirty(true); setImportedSha256(sha256); setIncompleteSaveWarning(null); setImportOpen(false); toast.success(`Imported ${summary.recognizedFieldCount} fields and ${summary.evidenceCount} quotes. Review, then save.`); }} />
        </>
      )}
    </section>
  );
}
