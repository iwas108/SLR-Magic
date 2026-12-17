import { useRef, useState } from 'react';
import type { SlrViewerSnapshotV2 } from '@slr-magic/contracts';
import {
  SNAPSHOT_FILE_PATTERN,
  importSnapshotFromFile,
  type EmbeddedViewerPdf,
  type SnapshotRejection,
} from '@viewer/lib/v2/importSnapshotV2';
import { buildSampleSnapshotV2 } from '@viewer/lib/v2/sampleSnapshotV2';
import type { RecentSnapshotMeta } from '@viewer/lib/v2/snapshotStoreV2';

interface DropzoneV2Props {
  recent: RecentSnapshotMeta[];
  initialRejection?: SnapshotRejection | null;
  onLoadSnapshot: (snapshot: SlrViewerSnapshotV2, embeddedPdfs?: EmbeddedViewerPdf[]) => void;
  onSelectRecent: (id: string) => void;
  onDeleteRecent: (id: string) => void;
}

export function DropzoneV2({
  recent,
  initialRejection = null,
  onLoadSnapshot,
  onSelectRecent,
  onDeleteRecent,
}: DropzoneV2Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [rejection, setRejection] = useState<SnapshotRejection | null>(initialRejection);
  const activeRejection = rejection ?? initialRejection;

  async function handleFile(file: File | undefined): Promise<void> {
    if (!file) return;
    setRejection(null);
    if (!SNAPSHOT_FILE_PATTERN.test(file.name)) {
      setRejection({
        title: 'Unsupported file extension',
        message: 'Select a .slr-viewer, .slr-viewer.json, or .json snapshot exported from SLR Workbench v2.0.',
        details: [`Selected file: ${file.name}`],
      });
      return;
    }
    const res = await importSnapshotFromFile(file);
    if ('error' in res) {
      setRejection(res.error);
      return;
    }
    onLoadSnapshot(res.snapshot, res.embeddedPdfs);
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-canvas text-primary">
      <div className="max-w-3xl w-full space-y-6">
        <div className="text-center space-y-2">
          <div className="inline-block px-2.5 py-0.5 rounded border border-default bg-surface text-xs font-semibold uppercase tracking-wider text-secondary">
            SLR-Magic v2.0 Read-Only Viewer
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-primary">
            Explore Verified SLR-Magic v2.0 Snapshots
          </h1>
          <p className="text-sm text-secondary max-w-2xl mx-auto">
            Open a <code className="font-mono">.slr-viewer</code> (gzip) or{' '}
            <code className="font-mono">.slr-viewer.json</code> snapshot exported from SLR Workbench
            to inspect the exact read-only PRISMA 2020 Flow Diagram, Record Journey, 19-Chart ECharts Studio, 3D Visual Studio, and Local PDF quote proofs.
          </p>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void handleFile(e.dataTransfer.files?.[0]);
          }}
          className={`border-2 border-dashed rounded-lg p-8 text-center transition-colors bg-surface ${
            dragging ? 'border-accent bg-subtle' : 'border-default'
          }`}
        >
          <input
            ref={inputRef}
            type="file"
            accept=".slr-viewer,.json,.gz,.zip"
            className="hidden"
            onChange={(e) => void handleFile(e.target.files?.[0])}
          />
          <p className="text-sm font-semibold text-primary mb-2">
            Drag and drop a <code className="font-mono">.slr-viewer</code> or{' '}
            <code className="font-mono">.slr-viewer.json</code> file here
          </p>
          <p className="text-xs text-secondary mb-5">
            All parsing, IndexedDB caching, and PDF proof verification run 100% locally in your browser.
          </p>
          <div className="flex items-center justify-center gap-3 flex-wrap">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="px-3.5 py-2 rounded text-xs font-medium bg-accent text-accent-contrast hover:opacity-90 cursor-pointer"
            >
              Choose .slr-viewer v2.0 File
            </button>
            <button
              type="button"
              onClick={() => onLoadSnapshot(buildSampleSnapshotV2())}
              className="px-3.5 py-2 rounded text-xs font-medium border border-default bg-surface text-primary hover:bg-subtle cursor-pointer"
            >
              Load Sample v2.0 Snapshot
            </button>
          </div>
        </div>

        {activeRejection && (
          <div role="alert" className="p-4 rounded border border-status-error-border bg-status-error-bg text-status-error-text space-y-1">
            <h2 className="text-sm font-semibold">{activeRejection.title}</h2>
            <p className="text-xs">{activeRejection.message}</p>
            {activeRejection.details.length > 0 && (
              <ul className="text-xs font-mono list-disc pl-5 space-y-0.5 max-h-36 overflow-auto">
                {activeRejection.details.slice(0, 12).map((d, idx) => (
                  <li key={idx}>{d}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        {recent.length > 0 && (
          <div className="p-4 rounded border border-default bg-surface space-y-3">
            <h2 className="text-sm font-semibold text-primary">Recent Offline Snapshots</h2>
            <div className="divide-y divide-default">
              {recent.map((r) => (
                <div key={r.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="font-semibold text-primary">{r.title}</div>
                    <div className="text-secondary">
                      {r.projectId} · {r.recordCount} records · exported {r.exportedAt.slice(0, 10)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectRecent(r.id)}
                      className="px-2.5 py-1 rounded text-xs font-medium bg-accent text-accent-contrast hover:opacity-90 cursor-pointer"
                    >
                      Open
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteRecent(r.id)}
                      className="px-2.5 py-1 rounded text-xs font-medium border border-default bg-surface text-primary hover:bg-subtle cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
