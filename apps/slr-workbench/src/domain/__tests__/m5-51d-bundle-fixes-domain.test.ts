import { describe, expect, it } from 'vitest';
import {
  assertReplicationBundleChunkSecurity,
  sanitizeLocalPathsDeep,
  stripLocalPathsFromText,
  stripPathToBasename,
} from '@/domain/reporting/bundle-security';
import {
  generateMethodsLogJson,
  normalizeTierLabel,
} from '@/domain/reporting/methods-log-generator';

describe('M5.51d domain — bundle security, multi-tier methods_log, manifest, benchmark & validation fixes', () => {
  it('Item 4: strips local paths and enforces Windows/Unix path + OS username security checks', () => {
    expect(stripPathToBasename('')).toBe('');
    expect(stripPathToBasename('C:\\Users\\Alice\\backups\\pre-rem.sqlite')).toBe('pre-rem.sqlite');
    expect(stripPathToBasename('/home/alice/data/file.ris')).toBe('file.ris');
    expect(stripLocalPathsFromText('Backup at C:\\Users\\Alice\\b.sqlite and /Users/alice/x.csv')).toBe(
      'Backup at b.sqlite and x.csv'
    );
    expect(stripLocalPathsFromText('C:\\\\')).toBe('C:\\\\');

    const sanitized = sanitizeLocalPathsDeep({
      backupPath: 'C:\\Users\\Researcher\\SLR-Magic\\backups\\pre.sqlite',
      outputDir: '/Users/Researcher/exports/out',
      nested: ['C:\\Users\\Researcher\\a.txt', 42, null],
    }) as Record<string, unknown>;
    expect(sanitized.backupPath).toBeUndefined();
    expect(sanitized.backupFileName).toBe('pre.sqlite');
    expect(sanitized.outputDir).toBe('out');
    expect(sanitized.nested).toEqual(['a.txt', 42, null]);

    // Already has backupFileName -> backupPath dropped without overwriting
    const withExistingName = sanitizeLocalPathsDeep({
      backupPath: 'C:\\Users\\Alice\\ignored.sqlite',
      backupFileName: 'kept.sqlite',
    }) as Record<string, unknown>;
    expect(withExistingName.backupPath).toBeUndefined();
    expect(withExistingName.backupFileName).toBe('kept.sqlite');

    // Legitimate bundle text passes
    expect(() =>
      assertReplicationBundleChunkSecurity(
        'decisions_log.md',
        'See https://doi.org/10.1000/home/test and protocol/codebook_v2.3.0.json',
        'researcher@uni.edu',
        'runner'
      )
    ).not.toThrow();

    // Rejects Windows drive, UNC, and file:/// URIs
    expect(() =>
      assertReplicationBundleChunkSecurity('methods_log.json', 'path="C:\\Users\\Alice\\db.sqlite"')
    ).toThrow(/local Windows path/);
    expect(() =>
      assertReplicationBundleChunkSecurity('methods_log.json', 'unc=\\\\server\\share\\file.txt')
    ).toThrow(/local Windows path/);
    expect(() =>
      assertReplicationBundleChunkSecurity('methods_log.json', 'link=file:///C:/Users/Alice/f.pdf')
    ).toThrow(/local Windows path/);

    // Rejects Unix root paths
    expect(() =>
      assertReplicationBundleChunkSecurity('methods_log.json', 'dir="/Users/alice/SLR-Magic"')
    ).toThrow(/local Unix path/);
    expect(() =>
      assertReplicationBundleChunkSecurity('methods_log.json', 'dir=/home/bob/data')
    ).toThrow(/local Unix path/);

    // Rejects OS username (including space / %20 encoded), ignores generic system names and short strings
    expect(() =>
      assertReplicationBundleChunkSecurity('methods_log.json', 'Actor: Jane Doe', null, 'Jane Doe')
    ).toThrow(/OS username/);
    expect(() =>
      assertReplicationBundleChunkSecurity('methods_log.json', 'URI: /u/Jane%20Doe/doc', null, 'Jane Doe')
    ).toThrow(/OS username/);
    expect(() =>
      assertReplicationBundleChunkSecurity('methods_log.json', 'root user ab', null, 'ab')
    ).not.toThrow();
  });

  it('Item 3: normalizes tiers and aggregates multiple tiers per stage in methods_log.json', () => {
    expect(normalizeTierLabel('')).toBe('Unknown');
    expect(normalizeTierLabel(null)).toBe('Unknown');
    expect(normalizeTierLabel('flex')).toBe('Flex');
    expect(normalizeTierLabel('STANDARD')).toBe('Standard');
    expect(normalizeTierLabel('batch')).toBe('Batch');
    expect(normalizeTierLabel('custom-tier')).toBe('custom-tier');

    const json = generateMethodsLogJson(
      [
        {
          stage: 'STAGE_4',
          runId: 'r-flex-std',
          protocolVersion: '1.4.1',
          promptHash: 'ph',
          modelId: 'gemini-3.1-pro',
          tier: 'flex',
          thinkingLevel: 'HIGH',
          startedAt: '2026-11-14T10:00:00Z',
          completedAt: '2026-11-16T10:00:00Z',
          recordsProcessed: 57,
          totalCostUsd: 1.5,
          promptTokensTotal: 1000,
          candidateTokensTotal: 500,
          tiersUsed: [
            {
              tier: 'Flex',
              numberOfCalls: 50,
              firstCallDate: '2026-11-14T10:00:00Z',
              lastCallDate: '2026-11-15T10:00:00Z',
              inputTokens: 800,
              outputTokens: 400,
              thinkingTokens: 100,
              totalCostUsd: 1.0,
            },
            {
              tier: 'Standard',
              numberOfCalls: 7,
              firstCallDate: '2026-11-15T12:00:00Z',
              lastCallDate: '2026-11-16T10:00:00Z',
              inputTokens: 200,
              outputTokens: 100,
              thinkingTokens: 20,
              totalCostUsd: 0.5,
            },
          ],
        },
        {
          stage: 'STAGE_4',
          runId: 'r-batch',
          protocolVersion: '1.4.1',
          promptHash: 'ph',
          modelId: 'gemini-3.1-pro',
          tier: 'batch',
          callCount: 3,
          thinkingLevel: 'HIGH',
          startedAt: '2026-11-17T08:00:00Z',
          completedAt: '2026-11-17T09:00:00Z',
          recordsProcessed: 3,
          totalCostUsd: 0.25,
          promptTokensTotal: 300,
          candidateTokensTotal: 150,
        },
        {
          stage: 'STAGE_2',
          runId: 'r-s2',
          protocolVersion: '1.2.0',
          promptHash: 'ph2',
          modelId: 'gemini-3-flash',
          thinkingLevel: 'HIGH',
          startedAt: '2026-11-01T08:00:00Z',
          completedAt: '2026-11-01T09:00:00Z',
          recordsProcessed: 2323,
          totalCostUsd: 2.0,
          promptTokensTotal: 2000,
          candidateTokensTotal: 500,
        },
      ],
      [{ eventId: 'ev1', backupPath: 'C:\\Users\\Alice\\backups\\b.sqlite' }],
      [
        {
          recordId: 'r1',
          originalFileId: 'f1',
          derivativeId: 'd1',
          originalSha256: 'a',
          derivedSha256: 'b',
          originalSizeBytes: 100,
          derivedSizeBytes: 50,
          pageCount: 5,
          method: 'IMAGE',
          ladderRung: '200_Q85',
          status: 'CONFIRMED',
          toolVersions: { binDir: '/Users/alice/bin' },
          validation: {},
          confirmedBy: 'researcher',
          confirmedAt: '2026-11-01T00:00:00Z',
          usedInRunIds: ['r-s2'],
          quoteVerificationSource: 'ORIGINAL_EXTRACTED_TEXT',
        },
      ]
    );
    const parsed = JSON.parse(json) as {
      stages: Array<{
        stage: string;
        tiersUsed: string[];
        numberOfCalls: number;
        protocolVersions: Array<{ version: string; sha256: string; numberOfCalls: number; totalCostUsd: number }>;
        tiers: Array<{ tier: string; numberOfCalls: number }>;
      }>;
      technicalErrorRemediation?: Array<Record<string, unknown>>;
      pdfOptimizations?: Array<{ toolVersions: Record<string, unknown> }>;
    };
    expect(parsed.stages[0]?.stage).toBe('STAGE_2');
    expect(parsed.stages[0]?.protocolVersions).toHaveLength(1);
    expect(parsed.stages[1]?.stage).toBe('STAGE_4');
    expect(parsed.stages[1]?.tiersUsed).toEqual(['Flex', 'Standard', 'Batch']);
    expect(parsed.stages[1]?.numberOfCalls).toBe(60);
    expect(parsed.stages[1]?.protocolVersions[0]?.numberOfCalls).toBe(60);
    expect(parsed.technicalErrorRemediation?.[0]?.backupPath).toBeUndefined();
    expect(parsed.technicalErrorRemediation?.[0]?.backupFileName).toBe('b.sqlite');
    expect(parsed.pdfOptimizations?.[0]?.toolVersions.binDir).toBe('bin');
  });
});
