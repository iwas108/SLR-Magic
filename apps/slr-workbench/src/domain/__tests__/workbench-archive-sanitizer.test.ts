import { describe, expect, it } from 'vitest';
import {
  assembleExplorerHtml,
  assertExplorerHtmlSecurity,
  assertExplorerJsonSecurity,
} from '@/domain/reporting/explorer-html';
import {
  sanitizeWorkbenchArchive,
  truncateQuoteWords,
} from '@/domain/reporting/workbench-archive-sanitizer';
import type { WorkbenchArchiveDb } from '@/domain/reporting/workbench-archive-types';

describe('workbench-archive-sanitizer', () => {
  it('truncates verbatim quotes to 40 words while leaving blank strings empty', () => {
    expect(truncateQuoteWords('   ')).toBe('');
    expect(truncateQuoteWords('short quote here', 40)).toBe('short quote here');
    const long50 = Array.from({ length: 50 }, (_, i) => `w${i}`).join(' ');
    const truncated = truncateQuoteWords(long50, 40);
    expect(truncated.endsWith(' ...')).toBe(true);
    expect(truncated.split(' ').length).toBe(41);
  });

  it('strips forbidden keys, local paths, and human notes when includeHumanNotes is false', () => {
    const longQuote = Array.from({ length: 48 }, (_, i) => `word${i}`).join(' ');
    const raw = {
      schemaVersion: 'slr-workbench-archive/2.0',
      meta: {
        projectName: 'Demo',
        protocolSemver: '1.0.0',
        codebookVersion: '2.3.0',
        variant: 'full',
        exportedAt: '2026-12-05T00:00:00Z',
        dataBlockSha256: '',
        withheldRecordCount: 0,
        includeHumanNotes: false,
        recordCount: 1,
        studyCount: 1,
        appCommitHash: 'abc',
        protocolVersions: ['v1.0.0#1'],
        template: 'edge-dt-anatomy.v2.yaml',
        blindLock: { active: false, withheldRecordCount: 0 },
      },
      project: { id: 'p1', name: 'Demo', description: 'Desc', createdAt: '2026-01-01', updatedAt: '2026-01-01' },
      protocols: { versions: [] },
      prisma: {
        metrics: {},
        svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
        activeProtocolVersionId: 'pv1',
        activeProtocolSemver: '1.0.0',
        availableProtocols: [],
      },
      reportsSummary: null,
      exportCounts: null,
      journey: {
        flowAll: {},
        flowDatabases: {},
        flowOtherMethods: {},
        records: [],
        sourceRows: [],
        sourceDbs: [],
        detailsByRecordId: {
          r1: {
            abstract: 'SECRET_ABSTRACT_SHOULD_VANISH',
            pdfPath: 'C:\\Users\\alice\\paper.pdf',
            humanNote: 'Secret human note',
            reasoning: 'AI reasoning unlimited ' + longQuote,
            quotes: [{ text: longQuote }],
            backupPath: 'C:\\Users\\alice\\backups\\pre_run.db',
            workDir: '/Users/alice/tmp/out',
          },
        },
      },
      twinAnatomy: { templates: [], activeTemplate: 'edge-dt-anatomy.v2.yaml', data: null },
      records: { items: [], sourceDbs: [], detailsByRecordId: {} },
      review: {
        stage1: {
          items: [{ quote: longQuote, costUsd: 0.42, totalCost: 1.5, humanRationale: 'Human note' }],
        },
        stage2: null,
        stage3: null,
        sourceDetailsByRecordId: {},
      },
      validation: {
        workbench: null,
        modelVsHumanByRunId: {},
        codingAgreementCsv: { detail: '', summary: '' },
        independentCoreCsv: { detail: '', summary: '' },
        stage3AgreementCsv: '',
      },
      coding: { workbench: null, exports: { long: '', wide: '', supplement: '', agreement: '' } },
      reportExports: {},
      runs: [{ id: 'run1', costUsd: 12.3, modelId: 'gemini-2.5' }],
    } as unknown as WorkbenchArchiveDb;

    const stripped = sanitizeWorkbenchArchive(raw, false);
    const json = JSON.stringify(stripped);
    expect(json).not.toContain('SECRET_ABSTRACT_SHOULD_VANISH');
    expect(json).not.toContain('costUsd');
    expect(json).not.toContain('totalCost');
    expect(json).not.toContain('Secret human note');
    expect(json).not.toContain('Human note');
    expect(json).toContain('xmlns=\\"http://www.w3.org/2000/svg\\"');
    expect(json).toContain('AI reasoning unlimited');
    expect(json).toContain('"backupFileName":"pre_run.db"');
    expect(json).toContain('"workDir":"out"');
    expect(() =>
      assertExplorerHtmlSecurity(
        `<html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'"></head><body><script id="slr-workbench-archive" type="application/octet-stream">C:\\\\Users\\\\alice\\\\leak</script></body></html>`,
        { payloadAlreadyVerified: true }
      )
    ).not.toThrow();
    const detail = stripped.journey.detailsByRecordId.r1 as unknown as {
      quotes: Array<{ text: string }>;
      humanNote: string | null;
    };
    expect(detail.humanNote).toBeNull();
    expect(detail.quotes[0]!.text.endsWith(' ...')).toBe(true);

    const keptNotes = sanitizeWorkbenchArchive(raw, true);
    expect(JSON.stringify(keptNotes)).toContain('Secret human note');
  });

  it('preserves explicit backupFileName, non-absolute paths, and enforces explorer HTML/JSON security', () => {
    const raw = {
      schemaVersion: 'slr-workbench-archive/2.0',
      journey: {
        detailsByRecordId: {
          r1: { backupFileName: 'existing.db', backupPath: 'C:\\Users\\alice\\other.db', relPath: 'relative/file.pdf' },
          r2: { backupFileName: '', backupPath: '   ' },
        },
      },
    } as unknown as WorkbenchArchiveDb;

    const out = sanitizeWorkbenchArchive(raw, true);
    const r1 = out.journey.detailsByRecordId.r1 as unknown as { backupFileName: string; backupPath?: string; relPath: string };
    const r2 = out.journey.detailsByRecordId.r2 as unknown as { backupFileName: string };
    expect(r1.backupFileName).toBe('existing.db');
    expect(r1.backupPath).toBeUndefined();
    expect(r1.relPath).toBe('relative/file.pdf');
    expect(r2.backupFileName).toBe('');

    const html = assembleExplorerHtml({
      title: 'A & B <"test\'>',
      shellHtml: '<html><head><meta http-equiv="Content-Security-Policy" content="default-src \'none\'"><title>__EXPLORER_TITLE__</title><style>/*__EXPLORER_CSS__*/</style></head><body><script id="slr-workbench-data" type="application/gzip+base64">__EXPLORER_DATA_JSON__</script><script>/*__EXPLORER_JS__*/</script></body></html>',
      inlineCss: 'body{}',
      inlineJs: 'const s="</script>";',
      payloadJson: '{"v":"<>&\\u2028\\u2029"}',
    });
    expect(html).toContain('A &amp; B &lt;&quot;test&#39;&gt;');
    expect(html).toContain('<\\/script>');
    expect(() => assertExplorerHtmlSecurity(html)).not.toThrow();
    expect(() => assertExplorerHtmlSecurity('<html></html>')).toThrow('default-src none');
    expect(() =>
      assertExplorerHtmlSecurity(
        '<html><meta http-equiv="Content-Security-Policy" content="default-src \'none\'">"abstract":"secret"</html>'
      )
    ).toThrow('forbidden abstract field');
    expect(() => assertExplorerJsonSecurity('{"ok":true}', { researcherEmail: null, osUsername: null })).not.toThrow();
    expect(() => assertExplorerJsonSecurity('{"costUsd":1.2}')).toThrow('forbidden costUsd field');
  });
});
