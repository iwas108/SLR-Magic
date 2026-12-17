import { describe, expect, it } from 'vitest';
import { extractJsonPayload, stripThinkingBlocks } from '../screening/reasoning-hygiene';

describe('reasoning-hygiene', () => {
  it('strips inline, multiline, case-insensitive, and unclosed <think> blocks plus outer code fences', () => {
    const inline = stripThinkingBlocks('<think>internal step</think>\n{"decision":"INCLUDE"}');
    expect(inline.cleanedText).toBe('{"decision":"INCLUDE"}');
    expect(inline.reasoningTrace).toBe('internal step');
    expect(inline.strippedChars).toBe('<think>internal step</think>'.length);

    const fenced = stripThinkingBlocks(
      '<THINK>\nline 1\nline 2\n</THINK>\n```json\n{"decision":"EXCLUDE"}\n```'
    );
    expect(fenced.cleanedText).toBe('{"decision":"EXCLUDE"}');
    expect(fenced.reasoningTrace).toBe('line 1\nline 2');

    const unclosed = stripThinkingBlocks('{"decision":"INCLUDE"}\n<think>dangling reasoning');
    expect(unclosed.cleanedText).toBe('{"decision":"INCLUDE"}');
    expect(unclosed.reasoningTrace).toBe('dangling reasoning');

    const empty = stripThinkingBlocks('<think>only thinking</think>');
    expect(empty.cleanedText).toBe('');
    expect(empty.reasoningTrace).toBe('only thinking');
  });

  it('extracts JSON directly, recovers balanced prose-wrapped JSON with escaped quotes, and rejects malformed output', () => {
    const direct = extractJsonPayload('<think>ok</think>{"decision":"INCLUDE","quotes":[]}');
    expect(direct.ok).toBe(true);
    if (direct.ok) {
      expect(direct.value.decision).toBe('INCLUDE');
      expect(direct.reasoningTrace).toBe('ok');
    }

    const wrapped = extractJsonPayload(
      'Here is my result: {"decision":"EXCLUDE","rationale":"Quote says \\"invalid\\" {ignored}" } trailing note'
    );
    expect(wrapped.ok).toBe(true);
    if (wrapped.ok) {
      expect(wrapped.value.decision).toBe('EXCLUDE');
    }

    const arrayOnly = extractJsonPayload('[1, 2, 3]');
    expect(arrayOnly.ok).toBe(false);

    const malformed = extractJsonPayload('not json at all {broken');
    expect(malformed.ok).toBe(false);

    const emptyRes = extractJsonPayload('<think>trace</think>');
    expect(emptyRes.ok).toBe(false);
    if (!emptyRes.ok) {
      expect(emptyRes.error).toContain('Empty LLM output');
    }
  });
});
