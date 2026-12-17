import { describe, expect, it } from 'vitest';
import {
  buildContextShards,
  computeLocalFirstTelemetry,
  estimateTokenCount,
  isLocalProvider,
} from '../screening/context-sharding';

describe('context-sharding', () => {
  it('identifies local engines and estimates token counts', () => {
    expect(isLocalProvider('OLLAMA')).toBe(true);
    expect(isLocalProvider('LOCAL_OPENAI')).toBe(true);
    expect(isLocalProvider('GEMINI')).toBe(false);
    expect(isLocalProvider('OPENAI')).toBe(false);
    expect(estimateTokenCount('')).toBe(0);
    expect(estimateTokenCount('12345678')).toBe(2);
  });

  it('handles empty pages, Tier 1 FULL_TEXT, Tier 2 SECTION_PRIORITIZED, and Tier 3 RELEVANT_PAGE_SHARDS', () => {
    const empty = buildContextShards({
      pages: [{ pageNumber: 1, text: '   ' }],
      contextWindowTokens: 4096,
      reservedPromptTokens: 500,
      reservedOutputTokens: 500,
    });
    expect(empty[0]?.tier).toBe('FULL_TEXT');
    expect(empty[0]?.text).toBe('');

    const full = buildContextShards({
      pages: [
        { pageNumber: 2, text: 'Results on edge device' },
        { pageNumber: 1, text: 'Abstract and Introduction' },
      ],
      contextWindowTokens: 4096,
      reservedPromptTokens: 500,
      reservedOutputTokens: 500,
    });
    expect(full).toHaveLength(1);
    expect(full[0]?.tier).toBe('FULL_TEXT');
    expect(full[0]?.pageNumbers).toEqual([1, 2]);
    expect(full[0]?.text).toContain('[Page 1]');

    const secPrioritized = buildContextShards({
      pages: [
        { pageNumber: 1, text: 'Abstract: '.padEnd(400, 'a') },
        { pageNumber: 2, text: 'Methods: '.padEnd(400, 'b') },
        { pageNumber: 3, text: 'References\n[1] Smith 2024 '.padEnd(800, 'r') },
      ],
      contextWindowTokens: 1200,
      reservedPromptTokens: 450,
      reservedOutputTokens: 450,
    });
    expect(secPrioritized).toHaveLength(1);
    expect(secPrioritized[0]?.tier).toBe('SECTION_PRIORITIZED');
    expect(secPrioritized[0]?.pageNumbers).toEqual([1, 2]);

    const multiShard = buildContextShards({
      pages: [
        { pageNumber: 1, text: 'Abstract edge latency '.padEnd(800, 'x') },
        { pageNumber: 2, text: 'Methods quantized model '.padEnd(800, 'y') },
        { pageNumber: 3, text: 'Evaluation '.padEnd(1600, 'z') },
      ],
      contextWindowTokens: 800,
      reservedPromptTokens: 200,
      reservedOutputTokens: 344,
      keywords: ['latency', 'quantized'],
    });
    expect(multiShard.length).toBeGreaterThanOrEqual(2);
    expect(multiShard[0]?.tier).toBe('RELEVANT_PAGE_SHARDS');
    expect(multiShard[0]?.totalShards).toBe(multiShard.length);
    expect(multiShard[multiShard.length - 1]?.text).toContain('...[truncated]');
  });

  it('forces $0.00 cost for local engines even when non-zero Mtok rates are supplied and computes cloud cost + tok/s', () => {
    const localTel = computeLocalFirstTelemetry({
      provider: 'OLLAMA',
      inputTokens: 2000,
      outputTokens: 500,
      thinkingTokens: 100,
      durationMs: 2000,
      contextTier: 'SECTION_PRIORITIZED',
      strippedReasoningChars: 42,
      inputUsdPerMtok: 10,
      outputUsdPerMtok: 30,
    });
    expect(localTel.isLocal).toBe(true);
    expect(localTel.costUsd).toBe(0);
    expect(localTel.tokensPerSecond).toBe(300);
    expect(localTel.strippedReasoningChars).toBe(42);

    const cloudTel = computeLocalFirstTelemetry({
      provider: 'OPENAI',
      inputTokens: 1_000_000,
      outputTokens: 500_000,
      thinkingTokens: null,
      durationMs: 0,
      inputUsdPerMtok: 2.5,
      outputUsdPerMtok: 10,
    });
    expect(cloudTel.isLocal).toBe(false);
    expect(cloudTel.costUsd).toBe(7.5);
    expect(cloudTel.tokensPerSecond).toBe(0);
  });
});
