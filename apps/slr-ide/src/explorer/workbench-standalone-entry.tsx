'use client';

import React from 'react';
import { createRoot } from 'react-dom/client';
import { initLocalPdfCatalog } from '@/ui/lib/local-pdf-store';
import { ReadOnlyWorkbenchApp } from './ReadOnlyWorkbenchApp';
import { loadArchiveDb } from './virtual-api/archive-store';
import { installVirtualApiRouter } from './virtual-api/router';

function bootstrap(): void {
  const rootEl = document.getElementById('app');
  if (!rootEl) return;
  try {
    const db = loadArchiveDb();
    initLocalPdfCatalog(db.journey.records, db.journey.detailsByRecordId);
    installVirtualApiRouter(db);
    createRoot(rootEl).render(<ReadOnlyWorkbenchApp db={db} />);
  } catch (err) {
    rootEl.textContent = `Failed to load Read-Only SLR Workbench Archive: ${
      err instanceof Error ? err.message : String(err)
    }`;
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap, { once: true });
} else {
  bootstrap();
}
