import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { CodingFieldsFooter } from '../screens/coding/CodingFieldsHeader';
import {
  handleCodingShortcutKeyDown,
  type UseCodingShortcutsParams,
} from '../screens/coding/useCodingShortcuts';

function createParams(overrides: Partial<UseCodingShortcutsParams> = {}): UseCodingShortcutsParams {
  return {
    canSave: true,
    canImportJson: true,
    canExportJson: true,
    isImportOpen: false,
    onSave: vi.fn(),
    onOpenImportJson: vi.fn(),
    onCloseImportJson: vi.fn(),
    onExportJson: vi.fn(),
    ...overrides,
  };
}

describe('Coding screen keyboard shortcuts & shortcut-only footer', () => {
  it('handles Ctrl+S and Cmd+S for saving and ignores Shift/Alt variants', () => {
    const params = createParams();
    const preventS = vi.fn();
    handleCodingShortcutKeyDown(
      { key: 's', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, repeat: false, preventDefault: preventS },
      params
    );
    expect(preventS).toHaveBeenCalledOnce();
    expect(params.onSave).toHaveBeenCalledOnce();

    const preventCmdS = vi.fn();
    handleCodingShortcutKeyDown(
      { key: 'S', ctrlKey: false, metaKey: true, shiftKey: false, altKey: false, repeat: false, preventDefault: preventCmdS },
      params
    );
    expect(preventCmdS).toHaveBeenCalledOnce();
    expect(params.onSave).toHaveBeenCalledTimes(2);

    for (const bad of [
      { shiftKey: true, altKey: false },
      { shiftKey: false, altKey: true },
    ]) {
      const preventBad = vi.fn();
      handleCodingShortcutKeyDown(
        { key: 's', ctrlKey: true, metaKey: false, repeat: false, preventDefault: preventBad, ...bad },
        params
      );
      expect(preventBad).not.toHaveBeenCalled();
    }
    expect(params.onSave).toHaveBeenCalledTimes(2);

    const disabledParams = createParams({ canSave: false });
    const preventDisabled = vi.fn();
    handleCodingShortcutKeyDown(
      { key: 's', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, repeat: false, preventDefault: preventDisabled },
      disabledParams
    );
    expect(preventDisabled).toHaveBeenCalledOnce();
    expect(disabledParams.onSave).not.toHaveBeenCalled();
  });

  it('handles Ctrl+J and Cmd+J for opening Import JSON without hijacking Ctrl+Shift+J', () => {
    const params = createParams();
    const preventJ = vi.fn();
    handleCodingShortcutKeyDown(
      { key: 'j', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, repeat: false, preventDefault: preventJ },
      params
    );
    expect(preventJ).toHaveBeenCalledOnce();
    expect(params.onOpenImportJson).toHaveBeenCalledOnce();

    const preventDevTools = vi.fn();
    handleCodingShortcutKeyDown(
      { key: 'J', ctrlKey: true, metaKey: false, shiftKey: true, altKey: false, repeat: false, preventDefault: preventDevTools },
      params
    );
    expect(preventDevTools).not.toHaveBeenCalled();
    expect(params.onOpenImportJson).toHaveBeenCalledOnce();

    const preventAltJ = vi.fn();
    handleCodingShortcutKeyDown(
      { key: 'j', ctrlKey: true, metaKey: false, shiftKey: false, altKey: true, repeat: false, preventDefault: preventAltJ },
      params
    );
    expect(preventAltJ).not.toHaveBeenCalled();

    const disabledParams = createParams({ canImportJson: false });
    handleCodingShortcutKeyDown(
      { key: 'j', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, repeat: false, preventDefault: vi.fn() },
      disabledParams
    );
    expect(disabledParams.onOpenImportJson).not.toHaveBeenCalled();
  });

  it('handles Ctrl+Shift+E and Cmd+Shift+E for Export JSON with drawer, repeat, disabled, and modifier guards', () => {
    const params = createParams();
    const preventWin = vi.fn();
    handleCodingShortcutKeyDown(
      { key: 'E', ctrlKey: true, metaKey: false, shiftKey: true, altKey: false, repeat: false, preventDefault: preventWin },
      params
    );
    expect(preventWin).toHaveBeenCalledOnce();
    expect(params.onExportJson).toHaveBeenCalledOnce();

    const preventMac = vi.fn();
    handleCodingShortcutKeyDown(
      { key: 'e', ctrlKey: false, metaKey: true, shiftKey: true, altKey: false, repeat: false, preventDefault: preventMac },
      params
    );
    expect(preventMac).toHaveBeenCalledOnce();
    expect(params.onExportJson).toHaveBeenCalledTimes(2);

    // Held-key repeat should not trigger duplicate downloads
    handleCodingShortcutKeyDown(
      { key: 'E', ctrlKey: true, metaKey: false, shiftKey: true, altKey: false, repeat: true, preventDefault: vi.fn() },
      params
    );
    expect(params.onExportJson).toHaveBeenCalledTimes(2);

    // Drawer open blocks export
    const drawerOpenParams = createParams({ isImportOpen: true });
    handleCodingShortcutKeyDown(
      { key: 'E', ctrlKey: true, metaKey: false, shiftKey: true, altKey: false, repeat: false, preventDefault: vi.fn() },
      drawerOpenParams
    );
    expect(drawerOpenParams.onExportJson).not.toHaveBeenCalled();

    // canExportJson false blocks export
    const disabledParams = createParams({ canExportJson: false });
    handleCodingShortcutKeyDown(
      { key: 'E', ctrlKey: true, metaKey: false, shiftKey: true, altKey: false, repeat: false, preventDefault: vi.fn() },
      disabledParams
    );
    expect(disabledParams.onExportJson).not.toHaveBeenCalled();

    // Bare Ctrl+E (no Shift) and Ctrl+Shift+Alt+E do not trigger export or preventDefault
    for (const bad of [
      { shiftKey: false, altKey: false },
      { shiftKey: true, altKey: true },
    ]) {
      const preventBad = vi.fn();
      handleCodingShortcutKeyDown(
        { key: 'e', ctrlKey: true, metaKey: false, repeat: false, preventDefault: preventBad, ...bad },
        params
      );
      expect(preventBad).not.toHaveBeenCalled();
    }
    expect(params.onExportJson).toHaveBeenCalledTimes(2);
  });

  it('handles Escape only when Import JSON drawer is open', () => {
    const closedParams = createParams({ isImportOpen: false });
    const preventClosed = vi.fn();
    handleCodingShortcutKeyDown(
      { key: 'Escape', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, repeat: false, preventDefault: preventClosed },
      closedParams
    );
    expect(preventClosed).not.toHaveBeenCalled();
    expect(closedParams.onCloseImportJson).not.toHaveBeenCalled();

    const openParams = createParams({ isImportOpen: true });
    const preventOpen = vi.fn();
    handleCodingShortcutKeyDown(
      { key: 'Escape', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, repeat: false, preventDefault: preventOpen },
      openParams
    );
    expect(preventOpen).toHaveBeenCalledOnce();
    expect(openParams.onCloseImportJson).toHaveBeenCalledOnce();
  });

  it('renders Save Human Review in CodingFieldsFooter with both Import JSON and Export JSON buttons hidden', () => {
    const html = renderToString(
      React.createElement(CodingFieldsFooter, {
        shortId: 'C03MCFHH',
        dirty: false,
        isSaving: false,
        disabled: false,
        onSave: () => {},
      })
    );
    expect(html).toContain('Save Human Review');
    expect(html).not.toContain('Import JSON');
    expect(html).not.toContain('Export JSON');
  });

  it('handles Alt+ArrowUp and Alt+ArrowDown for Prev/Next paper when import drawer is closed', () => {
    const onPrevPaper = vi.fn();
    const onNextPaper = vi.fn();
    const params = createParams({ onPrevPaper, onNextPaper });
    const preventUp = vi.fn();
    const preventDown = vi.fn();
    handleCodingShortcutKeyDown(
      { key: 'ArrowUp', ctrlKey: false, metaKey: false, shiftKey: false, altKey: true, repeat: false, preventDefault: preventUp },
      params
    );
    handleCodingShortcutKeyDown(
      { key: 'ArrowDown', ctrlKey: false, metaKey: false, shiftKey: false, altKey: true, repeat: false, preventDefault: preventDown },
      params
    );
    expect(preventUp).toHaveBeenCalledOnce();
    expect(preventDown).toHaveBeenCalledOnce();
    expect(onPrevPaper).toHaveBeenCalledOnce();
    expect(onNextPaper).toHaveBeenCalledOnce();

    handleCodingShortcutKeyDown(
      { key: 'ArrowDown', ctrlKey: false, metaKey: false, shiftKey: false, altKey: true, repeat: false, preventDefault: vi.fn() },
      createParams({ isImportOpen: true, onPrevPaper, onNextPaper })
    );
    expect(onNextPaper).toHaveBeenCalledOnce();
  });
});
