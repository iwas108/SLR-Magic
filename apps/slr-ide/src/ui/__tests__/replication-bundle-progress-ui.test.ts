import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ReplicationBundlePanel } from '@/ui/screens/reports/ReplicationBundlePanel';

describe('ReplicationBundlePanel Progress UI', () => {
  it('renders idle state with both buttons enabled and no progress bar', () => {
    const html = renderToStaticMarkup(
      React.createElement(ReplicationBundlePanel, {
        manifest: null,
        onDownloadManifest: () => {},
        onDownloadBundleZip: () => {},
      })
    );

    expect(html).toContain('Download Manifest (JSON)');
    expect(html).toContain('Download Replication Bundle (ZIP)');
    expect(html).not.toContain('data-testid="replication-bundle-progress"');
    expect(html).not.toContain('role="progressbar"');
  });

  it('renders active ZIP progress bar, step info, file badge, streamed bytes, disabled buttons, and Cancel button', () => {
    const html = renderToStaticMarkup(
      React.createElement(ReplicationBundlePanel, {
        manifest: null,
        onDownloadManifest: () => {},
        onDownloadBundleZip: () => {},
        onCancelBundle: () => {},
        bundleProgress: {
          jobId: 'zip_ui_001',
          projectId: 'proj-1',
          kind: 'zip',
          phase: 'BUILDING',
          stepIndex: 7,
          totalSteps: 13,
          percent: 47,
          stepLabel: 'Compiling full-text evidence quotes',
          currentFile: 'evidence_quotes.csv',
          detail: '20,000 / 45,857 rows',
          filesCompleted: 12,
          bytesCompressed: 320_512,
          error: null,
          startedAtMs: 1000,
          updatedAtMs: 9000,
          elapsedMs: 8000,
          bytesReceived: 320_512,
        },
      })
    );

    expect(html).toContain('data-testid="replication-bundle-progress"');
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('aria-valuenow="47"');
    expect(html).toContain('Building replication bundle (ZIP)...');
    expect(html).toContain('Step 7 of 13: Compiling full-text evidence quotes');
    expect(html).toContain('evidence_quotes.csv');
    expect(html).toContain('20,000 / 45,857 rows');
    expect(html).toContain('12 files processed');
    expect(html).toContain('313.0 KB streamed');
    expect(html).toContain('0:08');
    expect(html).toContain('Building ZIP...');
    expect(html).toContain('data-testid="cancel-bundle-btn"');
    expect(html).toContain('disabled="" data-testid="download-manifest-json-btn"');
    expect(html).toContain('disabled="" data-testid="download-bundle-zip-btn"');
  });

  it('renders active Manifest state, error alert, and completed summary', () => {
    const manifestHtml = renderToStaticMarkup(
      React.createElement(ReplicationBundlePanel, {
        manifest: null,
        onDownloadManifest: () => {},
        onDownloadBundleZip: () => {},
        bundleProgress: {
          jobId: 'man_ui_001',
          projectId: 'proj-1',
          kind: 'manifest',
          phase: 'BUILDING',
          stepIndex: 3,
          totalSteps: 10,
          percent: 24,
          stepLabel: 'Compiling combined screening table',
          currentFile: 'screening_long.csv',
          detail: null,
          filesCompleted: 0,
          bytesCompressed: 0,
          error: null,
          startedAtMs: 1000,
          updatedAtMs: 3000,
          elapsedMs: 2000,
          bytesReceived: 0,
        },
      })
    );
    expect(manifestHtml).toContain('Compiling replication manifest (JSON)...');
    expect(manifestHtml).toContain('Building Manifest...');

    const errorHtml = renderToStaticMarkup(
      React.createElement(ReplicationBundlePanel, {
        manifest: null,
        onDownloadManifest: () => {},
        onDownloadBundleZip: () => {},
        bundleError: 'Security violation in evidence_quotes.csv',
        onDismissBundleError: () => {},
      })
    );
    expect(errorHtml).toContain('data-testid="replication-bundle-error"');
    expect(errorHtml).toContain('role="alert"');
    expect(errorHtml).toContain('Security violation in evidence_quotes.csv');

    const doneHtml = renderToStaticMarkup(
      React.createElement(ReplicationBundlePanel, {
        manifest: null,
        onDownloadManifest: () => {},
        onDownloadBundleZip: () => {},
        lastCompletedSummary: {
          kind: 'zip',
          fileName: 'slr_replication_bundle_2026-12-02.zip',
          fileCount: 39,
          sizeBytes: 723_996,
          durationMs: 12_400,
        },
      })
    );
    expect(doneHtml).toContain('data-testid="replication-bundle-completed"');
    expect(doneHtml).toContain('slr_replication_bundle_2026-12-02.zip');
    expect(doneHtml).toContain('39 files, 707.0 KB');
    expect(doneHtml).toContain('12.4 s');
  });
});
