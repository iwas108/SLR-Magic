'use client';

import { useEffect } from 'react';

export interface UseCodingShortcutsParams {
  readonly canSave: boolean;
  readonly canImportJson: boolean;
  readonly canExportJson: boolean;
  readonly isImportOpen: boolean;
  readonly onSave: () => void;
  readonly onOpenImportJson: () => void;
  readonly onCloseImportJson: () => void;
  readonly onExportJson: () => void;
}

export type CodingShortcutKeyEvent = Pick<
  KeyboardEvent,
  'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey' | 'repeat' | 'preventDefault'
>;

export function handleCodingShortcutKeyDown(
  e: CodingShortcutKeyEvent,
  params: UseCodingShortcutsParams
): void {
  const key = e.key.toLowerCase();
  const hasPrimaryModifier = e.ctrlKey || e.metaKey;

  if (hasPrimaryModifier && !e.shiftKey && !e.altKey && key === 's') {
    e.preventDefault();
    if (params.canSave) params.onSave();
    return;
  }
  if (hasPrimaryModifier && !e.shiftKey && !e.altKey && key === 'j') {
    e.preventDefault();
    if (params.canImportJson) params.onOpenImportJson();
    return;
  }
  if (hasPrimaryModifier && e.shiftKey && !e.altKey && key === 'e') {
    e.preventDefault();
    if (!e.repeat && params.canExportJson && !params.isImportOpen) {
      params.onExportJson();
    }
    return;
  }
  if (e.key === 'Escape' && params.isImportOpen) {
    e.preventDefault();
    params.onCloseImportJson();
  }
}

export function useCodingShortcuts({
  canSave,
  canImportJson,
  canExportJson,
  isImportOpen,
  onSave,
  onOpenImportJson,
  onCloseImportJson,
  onExportJson,
}: UseCodingShortcutsParams): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      handleCodingShortcutKeyDown(e, {
        canSave,
        canImportJson,
        canExportJson,
        isImportOpen,
        onSave,
        onOpenImportJson,
        onCloseImportJson,
        onExportJson,
      });
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    canSave,
    canImportJson,
    canExportJson,
    isImportOpen,
    onSave,
    onOpenImportJson,
    onCloseImportJson,
    onExportJson,
  ]);
}
