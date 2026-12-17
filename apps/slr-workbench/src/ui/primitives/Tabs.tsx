'use client';

import React from 'react';

export interface TabItem {
  readonly id: string;
  readonly label: string;
  readonly content: React.ReactNode;
}

export interface TabsProps {
  readonly ariaLabel: string;
  readonly activeTabId: string;
  readonly onSelectTab: (tabId: string) => void;
  readonly items: ReadonlyArray<TabItem>;
}

/**
 * Single-level accessible tabs primitive (BLUEPRINT §6.3: one level only; never nested).
 */
export function Tabs({
  ariaLabel,
  activeTabId,
  onSelectTab,
  items,
}: TabsProps): React.ReactElement {
  const activeItem =
    items.find((item) => item.id === activeTabId) ?? items[0] ?? null;

  return (
    <div className="flex flex-col gap-5">
      <div
        role="tablist"
        aria-label={ariaLabel}
        className="flex flex-wrap items-center gap-1 border-b border-[var(--border-default)]"
      >
        {items.map((item) => {
          const isSelected = item.id === activeItem?.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              id={`tab-${item.id}`}
              aria-selected={isSelected}
              aria-controls={`tabpanel-${item.id}`}
              onClick={() => onSelectTab(item.id)}
              className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors duration-150 ${
                isSelected
                  ? 'border-[var(--accent-primary)] text-[var(--accent-primary)]'
                  : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {activeItem && (
        <div
          role="tabpanel"
          id={`tabpanel-${activeItem.id}`}
          aria-labelledby={`tab-${activeItem.id}`}
        >
          {activeItem.content}
        </div>
      )}
    </div>
  );
}
