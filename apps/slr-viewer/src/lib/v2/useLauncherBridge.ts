import { useEffect } from 'react';
import type { SlrViewerSnapshotV2 } from '@slr-magic/contracts';
import {
  importSnapshotFromBytes,
  type EmbeddedViewerPdf,
  type SnapshotRejection,
} from './importSnapshotV2';

interface UseLauncherBridgeOptions {
  onSnapshotLoaded: (snapshot: SlrViewerSnapshotV2, embeddedPdfs?: EmbeddedViewerPdf[]) => void;
  onSnapshotRejected: (rejection: SnapshotRejection) => void;
}

export function useLauncherBridge({
  onSnapshotLoaded,
  onSnapshotRejected,
}: UseLauncherBridgeOptions): void {
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const isLocalHttp =
      window.location.protocol.startsWith('http') &&
      (window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost');
    if (!isLocalHttp) return;

    let cancelled = false;
    let heartbeatTimer: number | null = null;
    let shutdownAttached = false;

    const handleBeforeUnload = () => {
      try {
        navigator.sendBeacon('/api/shutdown');
      } catch {
        // ignore beacon errors
      }
    };

    const autoload = new URLSearchParams(window.location.search).get('autoload');
    const skipHeartbeatProbe =
      (import.meta.env.DEV || window.location.pathname.endsWith('.html')) &&
      autoload !== 'initial-snapshot';

    if (!skipHeartbeatProbe) {
      void (async () => {
        try {
          const res = await fetch('/api/heartbeat', { method: 'POST' });
          if (!res.ok || cancelled) return;

          heartbeatTimer = window.setInterval(() => {
            fetch('/api/heartbeat', { method: 'POST' }).catch(() => {});
          }, 15_000);

          window.addEventListener('beforeunload', handleBeforeUnload);
          shutdownAttached = true;
        } catch {
          // Not running inside Go launcher; do not attach keep-alive loop
        }
      })();
    }

    if (autoload === 'initial-snapshot') {
      void (async () => {
        try {
          let res = await fetch('/api/snapshot');
          if (res.status === 404) res = await fetch('/initial-snapshot');
          if (!res.ok) {
            const errJson = (await res.json().catch(() => null)) as { error?: string } | null;
            if (!cancelled) {
              onSnapshotRejected({
                title: 'Failed to load CLI snapshot',
                message: errJson?.error ?? `Launcher returned HTTP ${res.status}.`,
                details: [`Status: ${res.status}`],
              });
            }
            return;
          }
          if (cancelled) return;
          const bytes = new Uint8Array(await res.arrayBuffer());
          if (cancelled) return;
          const parsed = await importSnapshotFromBytes(bytes);
          if (!parsed.ok) onSnapshotRejected(parsed.error);
          else onSnapshotLoaded(parsed.snapshot, parsed.embeddedPdfs ?? []);
        } catch (err) {
          if (!cancelled) {
            onSnapshotRejected({
              title: 'Failed to fetch CLI snapshot',
              message: err instanceof Error ? err.message : String(err),
              details: [],
            });
          }
        }
      })();
    }

    return () => {
      cancelled = true;
      if (heartbeatTimer !== null) window.clearInterval(heartbeatTimer);
      if (shutdownAttached) window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [onSnapshotLoaded, onSnapshotRejected]);
}
