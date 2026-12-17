export {
  CRITERION_HIGHLIGHT_STYLES,
  DEFAULT_HIGHLIGHT_STYLE,
  getCriterionHighlightStyle,
  type CriterionHighlightStyle,
} from './quote-colors';

export const themeTokens = {
  spacing: {
    gridUnitPx: 4,
    pagePaddingPx: 20,
    sectionGapPx: 20,
    fieldGapPx: 12,
  },
  typography: {
    baseFontSizePx: 13,
    lineHeight: 1.5,
    maxReadableChars: '80ch',
    fontSans: 'var(--font-ui-sans)',
    fontMono: 'var(--font-ui-mono)',
  },
  motion: {
    transitionFast: '120ms ease-out',
  },
  classes: {
    pageContainer:
      'min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]',
    surfaceCard:
      'bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-lg p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]',
    surfaceCardCompact:
      'bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-lg p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]',
    surfaceSubtle:
      'bg-[var(--bg-subtle)] border border-[var(--border-default)] rounded-md p-4',
    formColumn: 'max-w-[720px] flex flex-col gap-3',
    sectionStack: 'flex flex-col gap-5',
    label: 'block text-xs font-medium text-[var(--text-primary)] mb-1',
    helperText: 'text-xs text-[var(--text-secondary)]',
    monoText: 'font-mono text-xs text-[var(--text-secondary)]',
    input:
      'w-full px-2.5 py-1 text-xs leading-5 bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-strong)] rounded-md focus:outline-none focus:ring-1 focus:ring-[var(--accent-primary)]',
    buttonPrimary:
      'inline-flex items-center justify-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md bg-[var(--accent-primary)] text-[var(--accent-contrast)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)] focus:ring-offset-1 disabled:opacity-50 cursor-pointer',
    buttonSecondary:
      'inline-flex items-center justify-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)] disabled:opacity-50 cursor-pointer',
    buttonDanger:
      'inline-flex items-center justify-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md bg-[var(--status-error-bg)] text-[var(--status-error-text)] border border-[var(--status-error-border)] focus:outline-none focus:ring-2 focus:ring-[var(--status-error-text)] disabled:opacity-50 cursor-pointer',
  },
} as const;
