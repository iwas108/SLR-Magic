'use client';

import React, { useEffect } from 'react';
import { themeTokens } from '@/ui/theme/tokens';

export interface DrawerProps {
  readonly open: boolean;
  readonly title: string;
  readonly onClose: () => void;
  readonly children: React.ReactNode;
}

export function Drawer({
  open,
  title,
  onClose,
  children,
}: DrawerProps): React.ReactElement | null {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-black/40"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="w-[40vw] min-w-[380px] max-w-[640px] h-full bg-[var(--bg-surface)] text-[var(--text-primary)] border-l border-[var(--border-default)] flex flex-col overflow-y-auto"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--border-default)]">
          <h2 className="text-base font-semibold">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className={themeTokens.classes.buttonSecondary}
            aria-label="Close panel"
          >
            Close (Esc)
          </button>
        </div>
        <div className="p-6 flex-1">{children}</div>
      </aside>
    </div>
  );
}
