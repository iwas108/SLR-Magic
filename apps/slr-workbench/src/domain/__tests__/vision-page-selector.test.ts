import { describe, expect, it } from 'vitest';
import {
  HARD_MAX_VISION_PAGES,
  isVisionCapableModel,
  selectVisionCandidatePages,
} from '../fulltext/vision-page-selector';

describe('vision-page-selector', () => {
  const samplePages = [
    { pageNumber: 1, text: 'Long prose introduction '.repeat(20) },
    { pageNumber: 2, text: 'Sparse scanned page' },
    { pageNumber: 3, text: 'Architecture diagram Fig. 1 and narrative '.repeat(12), hasFigures: true },
    { pageNumber: 4, text: 'Table 1 results summary '.repeat(12), tableCount: 1 },
    { pageNumber: 5, text: 'Scan 2' },
    { pageNumber: 6, text: 'Scan 3' },
    { pageNumber: 7, text: 'Scan 4' },
    { pageNumber: 8, text: 'Scan 5' },
  ];

  it('detects vision-capable models and honors explicit override', () => {
    expect(isVisionCapableModel({ modelId: 'qwen2.5vl:7b' })).toBe(true);
    expect(isVisionCapableModel({ modelId: 'gemma3:27b' })).toBe(true);
    expect(isVisionCapableModel({ modelId: 'llama3.2:3b' })).toBe(false);
    expect(isVisionCapableModel({ modelId: 'custom-vlm', supportsVision: true })).toBe(true);
    expect(isVisionCapableModel({ modelId: 'gemma3:27b', supportsVision: false })).toBe(false);
  });

  it('remains disabled by default, rejects non-vision models, and caps selection at 6 pages', () => {
    const disabled = selectVisionCandidatePages({
      enabled: false,
      modelId: 'qwen2.5vl:7b',
      pages: samplePages,
    });
    expect(disabled.ok).toBe(true);
    if (disabled.ok) expect(disabled.value.selectedPageNumbers).toEqual([]);

    const nonVision = selectVisionCandidatePages({
      enabled: true,
      modelId: 'llama3.1:8b',
      pages: samplePages,
    });
    expect(nonVision.ok).toBe(false);

    const autoSelected = selectVisionCandidatePages({
      enabled: true,
      modelId: 'qwen2.5vl:7b',
      maxVisionPages: 20,
      pages: samplePages,
    });
    expect(autoSelected.ok).toBe(true);
    if (autoSelected.ok) {
      expect(autoSelected.value.selectedPageNumbers).toHaveLength(HARD_MAX_VISION_PAGES);
      expect(autoSelected.value.selectedPageNumbers).toEqual([2, 4, 5, 6, 7, 8]);
      expect(autoSelected.value.reasonsByPage[2]).toBe('LOW_TEXT_DENSITY_SCANNED');
      expect(autoSelected.value.reasonsByPage[4]).toBe('TABLE_CONTENT');
    }

    const figureOnly = selectVisionCandidatePages({
      enabled: true,
      modelId: 'gemma3:12b',
      pages: [
        { pageNumber: 1, text: 'Plain text '.repeat(30) },
        { pageNumber: 2, text: 'Diagram overview Figure 2 '.repeat(15) },
      ],
    });
    expect(figureOnly.ok).toBe(true);
    if (figureOnly.ok) {
      expect(figureOnly.value.selectedPageNumbers).toEqual([2]);
      expect(figureOnly.value.reasonsByPage[2]).toBe('FIGURE_CONTENT');
    }

    const explicit = selectVisionCandidatePages({
      enabled: true,
      modelId: 'gemma3:12b',
      maxVisionPages: 2,
      explicitPages: [4, 4, 1, 99, 2],
      pages: samplePages,
    });
    expect(explicit.ok).toBe(true);
    if (explicit.ok) {
      expect(explicit.value.selectedPageNumbers).toEqual([1, 4]);
      expect(explicit.value.reasonsByPage[1]).toBe('EXPLICIT_SELECTION');
    }
  });
});
