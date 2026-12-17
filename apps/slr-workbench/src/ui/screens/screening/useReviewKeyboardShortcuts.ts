'use client';

import { useEffect } from 'react';
import type { ExclusionCode, ScreeningDecision } from '@/domain/screening/types';
import type { ScreeningStageUi } from '@/ui/types';

export interface ReviewShortcutParams {
  readonly stage: ScreeningStageUi;
  readonly stageCodes?: readonly ExclusionCode[];
  readonly onSaveDecision: () => void;
  readonly onMoveSelection: (delta: number) => void;
  readonly onSetDecision: (dec: ScreeningDecision) => void;
  readonly onSetCodes: (codes: readonly ExclusionCode[]) => void;
  readonly onToggleCode: (code: ExclusionCode) => void;
  readonly onToggleFlag: () => void;
  readonly onToggleHelp: () => void;
  readonly onToggleHighlights?: () => void;
}

export function isShortcutTargetIgnored(
  target: EventTarget | Element | null,
  activeElement: Element | null = typeof document !== 'undefined' ? document.activeElement : null
): boolean {
  const checkElement = (el: EventTarget | Element | null): boolean => {
    if (!el || typeof (el as HTMLElement).tagName !== 'string') return false;
    const htmlEl = el as HTMLElement;
    const tag = htmlEl.tagName.toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'IFRAME') {
      return true;
    }
    if (
      htmlEl.isContentEditable ||
      htmlEl.contentEditable === 'true' ||
      htmlEl.getAttribute?.('contenteditable') === 'true'
    ) {
      return true;
    }
    if (
      typeof htmlEl.closest === 'function' &&
      htmlEl.closest('input, textarea, select, iframe, [contenteditable="true"]')
    ) {
      return true;
    }
    return false;
  };
  return checkElement(target) || checkElement(activeElement);
}

export function handleReviewShortcutKeyDown(
  e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'target' | 'preventDefault'>,
  params: ReviewShortcutParams,
  activeElement?: Element | null
): void {
  const {
    stage,
    stageCodes,
    onSaveDecision,
    onMoveSelection,
    onSetDecision,
    onSetCodes,
    onToggleCode,
    onToggleFlag,
    onToggleHelp,
    onToggleHighlights,
  } = params;

  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key === 'Enter') {
    const active = activeElement !== undefined ? activeElement : typeof document !== 'undefined' ? document.activeElement : null;
    const activeTag = active && typeof (active as HTMLElement).tagName === 'string' ? (active as HTMLElement).tagName.toUpperCase() : '';
    const targetTag = e.target && typeof (e.target as HTMLElement).tagName === 'string' ? (e.target as HTMLElement).tagName.toUpperCase() : '';
    if (activeTag === 'IFRAME' || targetTag === 'IFRAME') return;
    e.preventDefault();
    onSaveDecision();
    return;
  }

  // Single-key shortcuts never fire with Ctrl, Meta, or Alt modifiers
  if (e.ctrlKey || e.metaKey || e.altKey) {
    return;
  }

  // Single-key shortcuts never fire while focus is in an input, textarea, select, contenteditable, or PDF iframe
  if (isShortcutTargetIgnored(e.target, activeElement)) {
    return;
  }

  if (e.key === 'j' || e.key === 'J') {
    e.preventDefault();
    onMoveSelection(1);
  } else if (e.key === 'k' || e.key === 'K') {
    e.preventDefault();
    onMoveSelection(-1);
  } else if ((e.key === 'i' || e.key === 'I') && stage !== 'STAGE_3') {
    e.preventDefault();
    onSetDecision('INCLUDE');
    onSetCodes([]);
  } else if ((e.key === 'e' || e.key === 'E') && stage !== 'STAGE_3') {
    e.preventDefault();
    onSetDecision('EXCLUDE');
  } else if (e.key === 'f' || e.key === 'F') {
    e.preventDefault();
    onToggleFlag();
  } else if (/^[1-9]$/.test(e.key) && stage !== 'STAGE_3') {
    if (stageCodes && stageCodes.length > 0) {
      const targetCode = stageCodes[Number(e.key) - 1];
      if (targetCode) {
        e.preventDefault();
        onToggleCode(targetCode);
      }
    } else if (['1', '2', '3'].includes(e.key) && stage === 'STAGE_1') {
      e.preventDefault();
      onToggleCode(`EC-${e.key}` as ExclusionCode);
    } else if (['4', '5', '6', '7', '8', '9'].includes(e.key) && stage === 'STAGE_2') {
      e.preventDefault();
      onToggleCode(`EC-${e.key}` as ExclusionCode);
    } else if (['1', '2', '3'].includes(e.key) && stage === 'STAGE_2') {
      e.preventDefault();
      onToggleCode(`EC-${Number(e.key) + 3}` as ExclusionCode);
    }
  } else if (e.key === 'h' || e.key === 'H') {
    e.preventDefault();
    onToggleHighlights?.();
  } else if (e.key === '?') {
    e.preventDefault();
    onToggleHelp();
  }
}

export function useReviewKeyboardShortcuts(params: ReviewShortcutParams) {
  const {
    stage,
    stageCodes,
    onSaveDecision,
    onMoveSelection,
    onSetDecision,
    onSetCodes,
    onToggleCode,
    onToggleFlag,
    onToggleHelp,
    onToggleHighlights,
  } = params;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      handleReviewShortcutKeyDown(e, {
        stage,
        stageCodes,
        onSaveDecision,
        onMoveSelection,
        onSetDecision,
        onSetCodes,
        onToggleCode,
        onToggleFlag,
        onToggleHelp,
        onToggleHighlights,
      });
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    onMoveSelection,
    onSaveDecision,
    onSetCodes,
    onSetDecision,
    onToggleCode,
    onToggleFlag,
    onToggleHelp,
    onToggleHighlights,
    stage,
    stageCodes,
  ]);
}

