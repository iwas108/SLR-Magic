import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { prepareVisionPageAttachments } from '@/infra/fulltext/vision-page-renderer';

describe('WP-013 Phase 3B Vision Renderer', () => {
  it('renders up to 6 selected pages to <= 1280px JPEG via sharp and skips rendering when disabled', async () => {
    const pages = Array.from({ length: 8 }, (_, idx) => ({
      pageNumber: idx + 1,
      text: idx === 0 ? 'Normal prose introduction '.repeat(20) : 'Scan',
    }));

    let renderCalls = 0;
    const disabledRes = await prepareVisionPageAttachments({
      enabled: false,
      modelId: 'qwen2.5vl:7b',
      pages,
      renderPageImage: async () => {
        renderCalls += 1;
        return Buffer.alloc(0);
      },
    });
    expect(disabledRes.ok).toBe(true);
    if (disabledRes.ok) expect(disabledRes.value).toEqual([]);
    expect(renderCalls).toBe(0);

    const syntheticPng = await sharp({
      create: {
        width: 2400,
        height: 1600,
        channels: 3,
        background: { r: 240, g: 240, b: 240 },
      },
    })
      .png()
      .toBuffer();

    const enabledRes = await prepareVisionPageAttachments({
      enabled: true,
      modelId: 'qwen2.5vl:7b',
      maxVisionPages: 8,
      pages,
      renderPageImage: async () => {
        renderCalls += 1;
        return syntheticPng;
      },
    });
    expect(enabledRes.ok).toBe(true);
    if (enabledRes.ok) {
      expect(enabledRes.value).toHaveLength(6);
      expect(renderCalls).toBe(6);
      const first = enabledRes.value[0]!;
      expect(first.mimeType).toBe('image/jpeg');
      expect(first.width).toBe(1280);
      expect(first.height).toBe(853);
      expect(first.base64Data.length).toBeGreaterThan(100);
    }
  });
});
