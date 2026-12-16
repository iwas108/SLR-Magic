export interface PaletteColor {
  readonly bgLight: string;
  readonly borderLight: string;
  readonly bgDark: string;
  readonly borderDark: string;
  readonly textLight: string;
  readonly textDark: string;
}

export interface CriterionHighlightStyle extends PaletteColor {
  readonly code: string;
  readonly label: string;
}

export const CRITERION_PALETTE: ReadonlyArray<PaletteColor> = [
  // 0: Amber (EC-1)
  {
    bgLight: 'rgba(217, 119, 6, 0.35)',
    borderLight: '#b45309',
    bgDark: 'rgba(245, 158, 11, 0.35)',
    borderDark: '#f59e0b',
    textLight: '#92400e',
    textDark: '#fde68a',
  },
  // 1: Rose (EC-2)
  {
    bgLight: 'rgba(225, 29, 72, 0.35)',
    borderLight: '#be123c',
    bgDark: 'rgba(244, 63, 94, 0.35)',
    borderDark: '#f43f5e',
    textLight: '#9f1239',
    textDark: '#fecdd3',
  },
  // 2: Sky (EC-3)
  {
    bgLight: 'rgba(2, 132, 199, 0.35)',
    borderLight: '#0369a1',
    bgDark: 'rgba(14, 165, 233, 0.35)',
    borderDark: '#0ea5e9',
    textLight: '#075985',
    textDark: '#bae6fd',
  },
  // 3: Purple (EC-4)
  {
    bgLight: 'rgba(124, 58, 237, 0.35)',
    borderLight: '#6d28d9',
    bgDark: 'rgba(168, 85, 247, 0.35)',
    borderDark: '#a855f7',
    textLight: '#5b21b6',
    textDark: '#e9d5ff',
  },
  // 4: Teal (EC-5)
  {
    bgLight: 'rgba(13, 148, 136, 0.35)',
    borderLight: '#0f766e',
    bgDark: 'rgba(20, 184, 166, 0.35)',
    borderDark: '#14b8a6',
    textLight: '#115e59',
    textDark: '#99f6e4',
  },
  // 5: Indigo (EC-6)
  {
    bgLight: 'rgba(79, 70, 229, 0.35)',
    borderLight: '#4338ca',
    bgDark: 'rgba(99, 102, 241, 0.35)',
    borderDark: '#6366f1',
    textLight: '#3730a3',
    textDark: '#c7d2fe',
  },
  // 6: Pink (EC-7)
  {
    bgLight: 'rgba(219, 39, 119, 0.35)',
    borderLight: '#be185d',
    bgDark: 'rgba(236, 72, 153, 0.35)',
    borderDark: '#ec4899',
    textLight: '#9d174d',
    textDark: '#fbcfe8',
  },
  // 7: Cyan (EC-8)
  {
    bgLight: 'rgba(8, 145, 178, 0.35)',
    borderLight: '#0e7490',
    bgDark: 'rgba(6, 182, 212, 0.35)',
    borderDark: '#06b6d4',
    textLight: '#155e75',
    textDark: '#a5f3fc',
  },
  // 8: Orange (EC-9)
  {
    bgLight: 'rgba(234, 88, 12, 0.35)',
    borderLight: '#c2410c',
    bgDark: 'rgba(249, 115, 22, 0.35)',
    borderDark: '#f97316',
    textLight: '#9a3412',
    textDark: '#fed7aa',
  },
];

export const QA_HIGHLIGHT_STYLE: CriterionHighlightStyle = {
  code: 'QA',
  label: 'Quality Appraisal',
  bgLight: 'rgba(5, 150, 105, 0.35)',
  borderLight: '#047857',
  bgDark: 'rgba(16, 185, 129, 0.35)',
  borderDark: '#10b981',
  textLight: '#065f46',
  textDark: '#a7f3d0',
};

export const CODING_HIGHLIGHT_STYLE: CriterionHighlightStyle = {
  code: 'CODING',
  label: 'Coding Evidence',
  bgLight: 'rgba(202, 138, 4, 0.35)',
  borderLight: '#a16207',
  bgDark: 'rgba(234, 179, 8, 0.35)',
  borderDark: '#eab308',
  textLight: '#854d0e',
  textDark: '#fef08a',
};

export const DEFAULT_HIGHLIGHT_STYLE: CriterionHighlightStyle = {
  code: 'DEFAULT',
  label: 'Evidence Quote',
  bgLight: 'rgba(234, 179, 8, 0.35)',
  borderLight: '#ca8a04',
  bgDark: 'rgba(250, 204, 21, 0.35)',
  borderDark: '#facc15',
  textLight: '#713f12',
  textDark: '#fef08a',
};

export const CRITERION_HIGHLIGHT_STYLES: Readonly<Record<string, CriterionHighlightStyle>> = {
  'EC-1': { code: 'EC-1', label: 'EC-1', ...CRITERION_PALETTE[0]! },
  'EC-2': { code: 'EC-2', label: 'EC-2', ...CRITERION_PALETTE[1]! },
  'EC-3': { code: 'EC-3', label: 'EC-3', ...CRITERION_PALETTE[2]! },
  'EC-4': { code: 'EC-4', label: 'EC-4', ...CRITERION_PALETTE[3]! },
  'EC-5': { code: 'EC-5', label: 'EC-5', ...CRITERION_PALETTE[4]! },
  'EC-6': { code: 'EC-6', label: 'EC-6', ...CRITERION_PALETTE[5]! },
  'EC-7': { code: 'EC-7', label: 'EC-7', ...CRITERION_PALETTE[6]! },
  'EC-8': { code: 'EC-8', label: 'EC-8', ...CRITERION_PALETTE[7]! },
  'EC-9': { code: 'EC-9', label: 'EC-9', ...CRITERION_PALETTE[8]! },
  QA: QA_HIGHLIGHT_STYLE,
  CODING: CODING_HIGHLIGHT_STYLE,
};

export function getCriterionHighlightStyle(
  code?: string | null,
  customLabel?: string | null,
  paletteIndex?: number | null
): CriterionHighlightStyle {
  if (!code && !customLabel && paletteIndex === undefined) return DEFAULT_HIGHLIGHT_STYLE;

  const rawCode = (code ?? '').trim();
  const upper = rawCode.toUpperCase();

  if (upper.startsWith('QA')) {
    return {
      ...QA_HIGHLIGHT_STYLE,
      label: customLabel ?? QA_HIGHLIGHT_STYLE.label,
    };
  }

  if (
    upper.startsWith('COD') ||
    upper.startsWith('FIELD') ||
    upper.startsWith('EV-') ||
    upper.startsWith('EVIDENCE')
  ) {
    return {
      ...CODING_HIGHLIGHT_STYLE,
      label: customLabel ?? CODING_HIGHLIGHT_STYLE.label,
    };
  }

  if (paletteIndex !== null && paletteIndex !== undefined && paletteIndex >= 0) {
    const pal = CRITERION_PALETTE[paletteIndex % CRITERION_PALETTE.length]!;
    const fallbackCode = rawCode || `EC-${paletteIndex + 1}`;
    return {
      code: fallbackCode,
      label: customLabel ?? fallbackCode,
      ...pal,
    };
  }

  const ecMatch = upper.match(/^EC-?(\d+)$/i);
  if (ecMatch && ecMatch[1]) {
    const num = parseInt(ecMatch[1], 10);
    if (num >= 1 && num <= CRITERION_PALETTE.length) {
      const pal = CRITERION_PALETTE[num - 1]!;
      const canonicalCode = `EC-${num}`;
      return {
        code: canonicalCode,
        label: customLabel ?? (rawCode.includes('·') ? rawCode : canonicalCode),
        ...pal,
      };
    }
    return {
      ...DEFAULT_HIGHLIGHT_STYLE,
      code: `EC-${num}`,
      label: customLabel ?? (rawCode.includes('·') ? rawCode : `EC-${num}`),
    };
  }

  if (customLabel) {
    return {
      ...DEFAULT_HIGHLIGHT_STYLE,
      label: customLabel,
    };
  }

  return DEFAULT_HIGHLIGHT_STYLE;
}
