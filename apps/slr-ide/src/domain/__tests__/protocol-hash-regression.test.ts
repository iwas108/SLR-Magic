import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ELIGIBILITY_CRITERIA,
  DEFAULT_QA_THRESHOLDS,
  computeCodebookSha256,
  computeProtocolComponentHashes,
  type ProtocolPrompts,
  type ProtocolSchemas,
} from '../protocol/protocol-version';
import type { Codebook } from '../protocol/codebook-types';
import { canonicalJsonStringify, sha256Hex } from '../shared/sha256';
import { canonicalJsonStringifyForFingerprint } from '../protocol/protocol-lineage';

describe('M5.12.2 Protocol Hash and Run Request Hash Regression Tests', () => {
  const codebookFixture: Codebook = {
    codebook_id: 'cb_fixture_v1',
    version: '1.1.0',
    unit_of_analysis: 'study',
    global_rules: ['Rule 1\r\nRule 1 line 2'],
    fields: [
      {
        id: 'domain',
        section: 'Section 1',
        rq: 'RQ1',
        type: 'single_choice',
        question: 'Domain question\r\nwith CRLF?',
        codes: [
          { code: 'AGRI', label: 'Agriculture', definition: 'Farming\r\ndefinition.' },
        ],
      },
    ],
    content_sha256: 'cb_content_sha_stored',
  };

  const promptsFixtureWithCrlf: ProtocolPrompts = {
    stage1: {
      systemPrompt: 'Stage 1 system prompt\r\nwith carriage return\r\n',
      userPrompt: 'Stage 1 user prompt\r\nsecond line',
    },
    stage2: {
      systemPrompt: 'Stage 2 system prompt\r\nline 2',
      userPrompt: 'Stage 2 user prompt\r\nline 2',
    },
    stage3: {
      systemPrompt: 'Stage 3 system prompt\r\nline 2',
      userPrompt: 'Stage 3 user prompt\r\nline 2',
    },
    stage4: {
      systemPrompt: 'Stage 4 system\r\n{{codebook_rendered}}\r\nfooter',
      userPrompt: 'Stage 4 user\r\nline 2',
    },
  };

  const schemasFixtureWithUndefined: ProtocolSchemas = {
    stage1: { type: 'object', properties: { decision: { type: 'string' } }, optionalNote: undefined },
    stage2: { type: 'object', properties: { decision: { type: 'string' } } },
    stage3: { type: 'object', properties: { decision: { type: 'string' } } },
    stage4: {
      type: 'object',
      properties: { evidence: {}, fields: { type: 'object', properties: {}, required: [] } },
      required: ['evidence', 'fields'],
    },
  };

  const frozenFixture = {
    semver: '1.1.0',
    criteria: DEFAULT_ELIGIBILITY_CRITERIA,
    prompts: promptsFixtureWithCrlf,
    schemas: schemasFixtureWithUndefined,
    codebook: codebookFixture,
    qaThresholds: DEFAULT_QA_THRESHOLDS,
  };

  it('recomputing stored content SHA-256 and component hashes of frozen fixture version gives exactly stored values', () => {
    const computedHashes = computeProtocolComponentHashes(frozenFixture);

    // Stored expected hashes pinned for this frozen fixture
    const expectedOverall = 'd07b7d9f12bf0cb2b41b7af11775fa45e9dc5ed155f8a05b564a370f9cf4d288';
    const expectedCriteria = 'ac09bafdeb53f7f0b35d6b4992fa8cba9d08a93177854508996b59d8d15bca0d';
    const expectedCodebook = 'cdc5cf865c50251011fe547c00ea87360c9eb401e1db8f33798501c364d35b17';
    const expectedQa = '45f1a43c58582561225c137186a7f06da53537de78468b57bb007d0873464065';

    expect(computedHashes.overallSha256).toBe(expectedOverall);
    expect(computedHashes.criteriaSha256).toBe(expectedCriteria);
    expect(computedHashes.codebookSha256).toBe(expectedCodebook);
    expect(computedHashes.qaThresholdsSha256).toBe(expectedQa);

    // Codebook sha computation matches component codebookSha256
    expect(computeCodebookSha256(frozenFixture.codebook)).toBe(expectedCodebook);

    // Stage 1 system hash retains CRLF bytes exactly
    const expectedS1System = sha256Hex(promptsFixtureWithCrlf.stage1.systemPrompt);
    expect(computedHashes.stage1SystemSha256).toBe(expectedS1System);

    // Verifying that canonicalJsonStringify does NOT alter CRLF or drop undefined keys in shared hasher
    const normalizedLfPrompts: ProtocolPrompts = {
      ...promptsFixtureWithCrlf,
      stage1: {
        systemPrompt: promptsFixtureWithCrlf.stage1.systemPrompt.replace(/\r\n/g, '\n'),
        userPrompt: promptsFixtureWithCrlf.stage1.userPrompt.replace(/\r\n/g, '\n'),
      },
    };
    const lfHashes = computeProtocolComponentHashes({
      ...frozenFixture,
      prompts: normalizedLfPrompts,
    });
    // Content hash MUST differ if CRLF is modified, proving frozen reproducibility is preserved
    expect(lfHashes.overallSha256).not.toBe(expectedOverall);
  });

  it('run request hash is unchanged for an existing fixture request with CRLF and undefined fields', () => {
    const fixtureRequest: Record<string, unknown> = {
      model: 'gemini-2.5-flash',
      systemInstruction: {
        parts: [{ text: 'You are a systematic review assistant.\r\nFollow the protocol strictly.\r\n' }],
      },
      contents: [
        {
          role: 'user',
          parts: [{ text: 'Evaluate paper: Operational digital twins.\r\nAbstract:\r\n...' }],
        },
      ],
      generationConfig: {
        maxOutputTokens: 2048,
        temperature: undefined,
        topP: 0.95,
      },
    };

    const requestHash = sha256Hex(canonicalJsonStringify(fixtureRequest));
    const expectedRequestHash = '2e2370bbb1a35f8eb7d4e2dedc03295d7e8c6962113f8426e68fb03cf49670a8';

    expect(requestHash).toBe(expectedRequestHash);

    // If undefined key is stripped or CRLF normalized, the request hash would diverge
    const alteredRequest: Record<string, unknown> = {
      ...fixtureRequest,
      generationConfig: { maxOutputTokens: 2048, topP: 0.95 },
    };
    expect(sha256Hex(canonicalJsonStringify(alteredRequest))).not.toBe(expectedRequestHash);
  });

  it('canonicalJsonStringifyForFingerprint isolates CRLF and undefined normalization to fingerprints', () => {
    const objWithUndefinedAndCrlf = {
      b: 'line1\r\nline2',
      a: undefined,
      c: { nested: 'val\r\n', unused: undefined },
    };

    // Shared canonicalJsonStringify preserves undefined key and CRLF
    const sharedSerialized = canonicalJsonStringify(objWithUndefinedAndCrlf);
    expect(sharedSerialized).toContain('"a":undefined');
    expect(sharedSerialized).toContain('\\r\\n');

    // Fingerprint canonicaliser omits undefined keys and normalizes CRLF
    const fpSerialized = canonicalJsonStringifyForFingerprint(objWithUndefinedAndCrlf);
    expect(fpSerialized).not.toContain('"a":');
    expect(fpSerialized).not.toContain('"unused":');
    expect(fpSerialized).not.toContain('\\r\\n');
    expect(fpSerialized).toBe('{"b":"line1\\nline2","c":{"nested":"val\\n"}}');
  });
});
