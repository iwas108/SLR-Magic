import { describe, expect, it, vi } from 'vitest';
import {
  handleReviewShortcutKeyDown,
  isShortcutTargetIgnored,
  type ReviewShortcutParams,
} from '../screens/screening/useReviewKeyboardShortcuts';

function createMockParams(stage: ReviewShortcutParams['stage'] = 'STAGE_1') {
  return {
    stage,
    onSaveDecision: vi.fn(),
    onMoveSelection: vi.fn(),
    onSetDecision: vi.fn(),
    onSetCodes: vi.fn(),
    onToggleCode: vi.fn(),
    onToggleFlag: vi.fn(),
    onToggleHelp: vi.fn(),
    onToggleHighlights: vi.fn(),
  };
}

describe('Item 14 — Review keyboard shortcuts modifier and focus guards', () => {
  it('Ctrl+F, Ctrl+E, Cmd+F, and Alt+E select no decision and do not prevent default', () => {
    const params = createMockParams('STAGE_1');
    const bodyTarget = { tagName: 'DIV' } as unknown as EventTarget;

    for (const combo of [
      { key: 'f', ctrlKey: true, metaKey: false, altKey: false },
      { key: 'F', ctrlKey: true, metaKey: false, altKey: false },
      { key: 'e', ctrlKey: true, metaKey: false, altKey: false },
      { key: 'f', ctrlKey: false, metaKey: true, altKey: false },
      { key: 'i', ctrlKey: false, metaKey: true, altKey: false },
      { key: 'e', ctrlKey: false, metaKey: false, altKey: true },
    ]) {
      const preventDefault = vi.fn();
      handleReviewShortcutKeyDown(
        { ...combo, target: bodyTarget, preventDefault },
        params,
        null
      );
      expect(preventDefault).not.toHaveBeenCalled();
    }

    expect(params.onSetDecision).not.toHaveBeenCalled();
    expect(params.onToggleFlag).not.toHaveBeenCalled();
    expect(params.onToggleCode).not.toHaveBeenCalled();
  });

  it('typing "e", "i", or "f" in the rationale textarea, input, select, contenteditable, or PDF iframe selects no decision', () => {
    const params = createMockParams('STAGE_1');
    const targets = [
      { tagName: 'TEXTAREA' },
      { tagName: 'INPUT' },
      { tagName: 'SELECT' },
      { tagName: 'IFRAME' },
      { tagName: 'DIV', isContentEditable: true },
      { tagName: 'SPAN', getAttribute: (attr: string) => (attr === 'contenteditable' ? 'true' : null) },
    ];

    for (const t of targets) {
      expect(isShortcutTargetIgnored(t as unknown as EventTarget, null)).toBe(true);
      for (const key of ['e', 'E', 'i', 'I', 'f', 'F', '1', 'j', 'k']) {
        const preventDefault = vi.fn();
        handleReviewShortcutKeyDown(
          { key, ctrlKey: false, metaKey: false, altKey: false, target: t as unknown as EventTarget, preventDefault },
          params,
          null
        );
        expect(preventDefault).not.toHaveBeenCalled();
      }
    }

    // Also test when activeElement is the PDF iframe even if event target is document/body
    const bodyTarget = { tagName: 'BODY' } as unknown as EventTarget;
    const iframeActive = { tagName: 'IFRAME' } as unknown as Element;
    handleReviewShortcutKeyDown(
      { key: 'e', ctrlKey: false, metaKey: false, altKey: false, target: bodyTarget, preventDefault: vi.fn() },
      params,
      iframeActive
    );

    expect(params.onSetDecision).not.toHaveBeenCalled();
    expect(params.onToggleFlag).not.toHaveBeenCalled();
    expect(params.onMoveSelection).not.toHaveBeenCalled();
  });

  it('"E" alone selects Exclude without auto-picking an EC code across Stage 1 and Stage 2, "I" selects Include, and Ctrl+Enter saves', () => {
    for (const stage of ['STAGE_1', 'STAGE_2'] as const) {
      const stageParams = createMockParams(stage);
      const bodyTarget = { tagName: 'DIV' } as unknown as EventTarget;
      const preventE = vi.fn();
      handleReviewShortcutKeyDown(
        { key: 'e', ctrlKey: false, metaKey: false, altKey: false, target: bodyTarget, preventDefault: preventE },
        stageParams,
        null
      );
      expect(preventE).toHaveBeenCalledOnce();
      expect(stageParams.onSetDecision).toHaveBeenCalledWith('EXCLUDE');
      expect(stageParams.onToggleCode).not.toHaveBeenCalled();
    }

    const params = createMockParams('STAGE_1');
    const bodyTarget = { tagName: 'DIV' } as unknown as EventTarget;

    const preventI = vi.fn();
    handleReviewShortcutKeyDown(
      { key: 'I', ctrlKey: false, metaKey: false, altKey: false, target: bodyTarget, preventDefault: preventI },
      params,
      null
    );
    expect(preventI).toHaveBeenCalledOnce();
    expect(params.onSetDecision).toHaveBeenCalledWith('INCLUDE');
    expect(params.onSetCodes).toHaveBeenCalledWith([]);

    const preventSave = vi.fn();
    handleReviewShortcutKeyDown(
      { key: 'Enter', ctrlKey: true, metaKey: false, altKey: false, target: bodyTarget, preventDefault: preventSave },
      params,
      null
    );
    expect(preventSave).toHaveBeenCalledOnce();
    expect(params.onSaveDecision).toHaveBeenCalledOnce();
  });
});
