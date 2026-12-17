import { describe, expect, it } from 'vitest';
import {
  assertReplicationBundleChunkSecurity,
  generateReplicationBundleReadme,
} from '@/domain/reporting/replication-bundle-readme';

describe('M5.51c domain — README & chunk security (100% branch coverage)', () => {
  it('generateReplicationBundleReadme renders active and inactive blind-lock and stage lineage variants', () => {
    const active = generateReplicationBundleReadme({
      projectName: 'Edge SLR',
      projectId: 'p1',
      exportTimestamp: '2026-12-01T10:00:00Z',
      protocolVersion: '1.4.1',
      protocolSha256: 'abc123',
      stageProtocolVersions: { stage1: '1.0.0', stage2: '1.0.0', stage3: '1.0.0', stage4: '1.4.1' },
      blindLock: { active: true, withheldRecordCount: 5 },
      filePaths: ['README.md', 'screening_long.csv', 'replication_manifest.json'],
    });
    expect(active).toContain('# SLR Replication Bundle — Edge SLR');
    expect(active).toContain('Stage 1: v1.0.0 | Stage 2: v1.0.0 | Stage 3: v1.0.0 | Stage 4: v1.4.1');
    expect(active).toContain('Blind lock is **ACTIVE** (5 record(s) withheld');
    expect(active).toContain('## Included Files (3)');

    const inactive = generateReplicationBundleReadme({
      projectName: 'Edge SLR',
      projectId: 'p1',
      exportTimestamp: '2026-12-01T10:00:00Z',
      protocolVersion: '1.0.0',
      protocolSha256: 'abc123',
      stageProtocolVersions: {},
      blindLock: { active: false, withheldRecordCount: 0 },
      filePaths: ['README.md'],
    });
    expect(inactive).not.toContain('Stage Protocol Lineage');
    expect(inactive).toContain('Blind lock is inactive');

    const minimal = generateReplicationBundleReadme({
      projectName: 'Edge SLR',
      projectId: 'p1',
      exportTimestamp: '2026-12-01T10:00:00Z',
      protocolVersion: '1.0.0',
      protocolSha256: 'abc123',
      filePaths: [],
    });
    expect(minimal).toContain('Blind lock is inactive');
  });

  it('assertReplicationBundleChunkSecurity allows prisma_2020_flow.pdf and blocks raw PDFs, keys, tokens, and researcher email', () => {
    expect(() => assertReplicationBundleChunkSecurity('prisma_2020_flow.pdf', '%PDF-1.4')).not.toThrow();
    expect(() => assertReplicationBundleChunkSecurity('screening_long.csv', 'ok,row', 'a@b.c')).not.toThrow();
    expect(() => assertReplicationBundleChunkSecurity('screening_long.csv', 'ok,row', '   ')).not.toThrow();

    expect(() => assertReplicationBundleChunkSecurity('papers/study.pdf', '')).toThrow(/must never contain PDF files/);
    expect(() => assertReplicationBundleChunkSecurity('notes.txt', 'x %PDF-1.7 y')).toThrow(/binary PDF content/);
    expect(() =>
      assertReplicationBundleChunkSecurity('methods_log.json', 'AIzaSy' + 'A'.repeat(33))
    ).toThrow(/API key or secret/);
    expect(() =>
      assertReplicationBundleChunkSecurity('methods_log.json', 'Bearer ' + 't'.repeat(24))
    ).toThrow(/API key or secret/);
    expect(() =>
      assertReplicationBundleChunkSecurity('methods_log.json', 'Contact: Researcher@Example.COM', 'researcher@example.com')
    ).toThrow(/researcher email/);
  });
});
