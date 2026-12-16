'use client';

import React, { useEffect, useRef, useState } from 'react';
import { safeStorageGet, safeStorageSet } from '@/ui/lib/workbench-mode';

export interface SplitPaneProps {
  readonly storageKey: string;
  readonly defaultLeftPercent?: number;
  readonly minLeftPercent?: number;
  readonly maxLeftPercent?: number;
  readonly leftTitle: string;
  readonly rightTitle: string;
  readonly leftPane: React.ReactNode;
  readonly rightPane: React.ReactNode;
}

export function SplitPane({
  storageKey,
  defaultLeftPercent = 52,
  minLeftPercent = 25,
  maxLeftPercent = 75,
  leftTitle,
  rightTitle,
  leftPane,
  rightPane,
}: SplitPaneProps): React.ReactElement {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [leftPercent, setLeftPercent] = useState<number>(defaultLeftPercent);
  const [dragging, setDragging] = useState<boolean>(false);

  useEffect(() => {
    const saved = safeStorageGet(`slr.split.${storageKey}`);
    if (saved) {
      const parsed = Number(saved);
      if (
        !Number.isNaN(parsed) &&
        parsed >= minLeftPercent &&
        parsed <= maxLeftPercent
      ) {
        setLeftPercent(parsed);
      }
    }
  }, [storageKey, minLeftPercent, maxLeftPercent]);

  const updatePercent = (next: number): void => {
    const clamped = Math.min(
      maxLeftPercent,
      Math.max(minLeftPercent, Math.round(next))
    );
    setLeftPercent(clamped);
    safeStorageSet(`slr.split.${storageKey}`, String(clamped));
  };

  useEffect(() => {
    if (!dragging) return;
    const handleMouseMove = (event: MouseEvent): void => {
      if (!containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      if (rect.width <= 0) return;
      const pct = ((event.clientX - rect.left) / rect.width) * 100;
      updatePercent(pct);
    };
    const handleMouseUp = (): void => {
      setDragging(false);
    };
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [dragging]);

  return (
    <div
      ref={containerRef}
      className="flex w-full h-[460px] border border-[var(--border-default)] rounded bg-[var(--bg-surface)] overflow-hidden"
    >
      <section
        aria-label={leftTitle}
        style={{ width: `${leftPercent}%` }}
        className="h-full overflow-y-auto p-5 flex flex-col gap-3"
      >
        <header className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)] border-b border-[var(--border-default)] pb-2">
          {leftTitle}
        </header>
        <div className="flex-1">{leftPane}</div>
      </section>

      <div
        role="separator"
        tabIndex={0}
        aria-label="Resize split panes"
        aria-orientation="vertical"
        aria-valuemin={minLeftPercent}
        aria-valuemax={maxLeftPercent}
        aria-valuenow={leftPercent}
        onMouseDown={() => setDragging(true)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') {
            e.preventDefault();
            updatePercent(leftPercent - 3);
          } else if (e.key === 'ArrowRight') {
            e.preventDefault();
            updatePercent(leftPercent + 3);
          }
        }}
        className="w-2 bg-[var(--bg-subtle)] hover:bg-[var(--accent-primary)] focus:bg-[var(--accent-primary)] focus:outline-none cursor-col-resize flex items-center justify-center border-x border-[var(--border-default)] transition-colors duration-150"
      >
        <span className="text-xs font-mono text-[var(--text-secondary)] select-none">
          ||
        </span>
      </div>

      <section
        aria-label={rightTitle}
        style={{ width: `${100 - leftPercent}%` }}
        className="h-full overflow-y-auto p-5 flex flex-col gap-3"
      >
        <header className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)] border-b border-[var(--border-default)] pb-2">
          {rightTitle}
        </header>
        <div className="flex-1">{rightPane}</div>
      </section>
    </div>
  );
}
