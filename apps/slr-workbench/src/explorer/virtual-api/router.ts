import type { WorkbenchArchiveDb } from '@/domain/reporting/workbench-archive-types';
import { handleCoreRoutes } from './handlers-core';
import { handleExtractionRoutes } from './handlers-extraction';
import { handleReportingVisualRoutes } from './handlers-reporting-visual';
import { handleScreeningRoutes } from './handlers-screening';

let activeDb: WorkbenchArchiveDb | null = null;
let originalFetch: typeof window.fetch | null = null;

const LAUNCHER_PASSTHROUGH_PATHS = new Set([
  '/api/heartbeat',
  '/api/shutdown',
  '/api/snapshot',
  '/initial-snapshot',
]);

export function getActiveVirtualApiDb(): WorkbenchArchiveDb | null {
  return activeDb;
}

export function setVirtualApiDb(db: WorkbenchArchiveDb): void {
  activeDb = db;
}

export function uninstallVirtualApiRouter(): void {
  if (typeof window !== 'undefined' && originalFetch) {
    window.fetch = originalFetch;
    originalFetch = null;
  }
  activeDb = null;
}

export function installVirtualApiRouter(db: WorkbenchArchiveDb): void {
  activeDb = db;
  if (typeof window === 'undefined' || originalFetch !== null) return;
  originalFetch = window.fetch.bind(window);

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const rawUrl =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const parsed = new URL(rawUrl, 'http://127.0.0.1');
    const pathname = parsed.pathname;

    if (LAUNCHER_PASSTHROUGH_PATHS.has(pathname) && originalFetch) {
      return originalFetch(input, init);
    }

    if (!pathname.startsWith('/api/')) {
      return new Response(
        JSON.stringify({ error: 'External network requests are disabled in Read-Only Archive mode.' }),
        { status: 403, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (method !== 'GET') {
      return new Response(
        JSON.stringify({ error: 'Read-only archive: mutations are disabled.' }),
        { status: 403, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (!activeDb) {
      return new Response(
        JSON.stringify({ error: 'No active archive loaded in Read-Only Virtual API.' }),
        { status: 404, headers: { 'Content-Type': 'application/json' } },
      );
    }

    const res =
      handleCoreRoutes(activeDb, pathname, parsed.searchParams) ??
      handleScreeningRoutes(activeDb, pathname, parsed.searchParams) ??
      handleExtractionRoutes(activeDb, pathname, parsed.searchParams) ??
      handleReportingVisualRoutes(activeDb, pathname, parsed.searchParams);

    if (res) return res;

    return new Response(
      JSON.stringify({ error: `Not found in Read-Only Archive: ${pathname}` }),
      { status: 404, headers: { 'Content-Type': 'application/json' } },
    );
  };
}
