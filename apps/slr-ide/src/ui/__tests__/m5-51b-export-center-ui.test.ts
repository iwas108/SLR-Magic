import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ReportExportCountsDto } from '@/domain/reporting/types';
import { ExportCenterPanel } from '@/ui/screens/reports/ExportCenterPanel';
import { EXPORT_CATALOG } from '@/ui/screens/reports/export-catalog';

describe('M5.51b ExportCenterPanel UI', () => {
  it('renders server-computed counts with explicit units, accurate descriptions, zero "verified" wording, and superseded D38 buttons', () => {
    const exportCounts: ReportExportCountsDto = {
      protocolVersionId: 'pv-2',
      supersededD38Samples: [
        { id: 'd38-old-12345678', seed: 'seed-1', supersededByDecision: 'D38-rev1' },
      ],
      items: {
        search_and_import_log: { count: 9, unit: 'rows', available: true },
        deduplication_log: { count: 2946, unit: 'rows', available: true },
        stage1_decisions: { count: 9198, unit: 'rows', available: true },
        screening_decisions: { count: 10513, unit: 'rows', available: true },
        fulltext_exclusions: { count: 2957, unit: 'rows', available: true },
        retrieval_log: { count: 3275, unit: 'rows', available: true },
        included_studies: { count: 58, unit: 'reports', available: true },
        zotero_zip: { count: 58, unit: 'reports', secondaryLabel: '57 primary, 1 companion', available: true },
        evidence_quotes: { count: 4200, unit: 'rows', available: true },
        quality_appraisal: { count: 57, unit: 'rows', available: true },
        coding: { count: 57, unit: 'rows', available: true },
        coding_long: { count: 980, unit: 'rows', available: true },
        evidence_supplement: { count: 610, unit: 'rows', available: true },
        rmn_table: { count: 57, unit: 'rows', available: true },
        validation_results: { count: 14, unit: 'rows', available: true },
        coding_agreement: { count: 10, unit: 'rows', available: true },
        independent_core_agreement: { count: 55, unit: 'rows', available: true },
        independent_core_summary: { count: 7, unit: 'rows', available: true },
        prisma_counts_csv: { count: 43, unit: 'rows', available: true },
        prisma_counts_json: { count: 1, unit: 'file', available: true },
        prisma_flow: { count: 1, unit: 'file', available: true },
        prisma_flow_pdf: { count: 1, unit: 'file', available: true },
        methods_log: { count: 1, unit: 'file', secondaryLabel: '18 run logs', available: true },
        decisions_log: { count: 1, unit: 'file', secondaryLabel: 'D1–D39', available: true },
        protocol_files: { count: 15, unit: 'files', available: true },
        verification_pack: {
          count: 57,
          unit: 'primary studies',
          secondaryLabel: '5 files (companion reports are listed in the included studies export)',
          available: true,
        },
      },
    };

    const html = renderToStaticMarkup(
      React.createElement(ExportCenterPanel, {
        exportCounts,
        onExportType: () => {},
        onExportVerificationPack: () => {},
        onDownloadSvg: () => {},
        onDownloadPdf: () => {},
        onDownloadZoteroZip: () => {},
      })
    );

    expect(html.toLowerCase()).not.toContain('verified');
    expect(html).toContain('Export for Zotero (.zip)');
    expect(html).toContain('data-testid="zotero-scope-select"');
    expect(html).toContain('57 primary, 1 companion');
    expect(html).toContain('9 rows');
    expect(html).toContain('58 reports');
    expect(html).toContain('15 files');
    expect(html).toContain('1 file · D1–D39');
    expect(html).toContain('57 primary studies · 5 files (companion reports are listed in the included studies export)');
    expect(html).toContain('trial duration (value, unit, verbatim), and derived statuses/flags');
    expect(html).toContain('item lists (hardware, models, runtime measurements) are in the long coding export');
    expect(html).toContain('R/M/N item status and reason codes');
    expect(html).toContain('item-list quotes (hardware, models, runtime measurements) are in the long coding export');
    expect(html).toContain('Download superseded (seed-1)');

    for (const item of EXPORT_CATALOG) {
      expect(html).toContain(`data-testid="export-item-${item.id}"`);
    }

    const decisionsEntry = EXPORT_CATALOG.find((c) => c.id === 'decisions_log');
    expect(decisionsEntry?.description).not.toContain('D1–D39');
  });

  it('renders per-card "counting…" placeholders while exportCountsBusy is true without disabling export buttons', () => {
    const html = renderToStaticMarkup(
      React.createElement(ExportCenterPanel, {
        exportCounts: null,
        exportCountsBusy: true,
        onExportType: () => {},
        onExportVerificationPack: () => {},
        onDownloadSvg: () => {},
        onDownloadPdf: () => {},
      })
    );
    expect(html).toContain('counting…');
    expect(html).not.toContain('disabled="" data-testid="export-verification-pack-btn"');
  });
});
