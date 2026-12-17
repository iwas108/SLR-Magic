'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { safeStorageGet, safeStorageSet } from '@/ui/lib/workbench-mode';
import { toast } from '@/ui/components/Sonner';
import type { SystemStatusUiDto } from '@/ui/types';
import { controlBackgroundWorker, fetchSystemStatus, patchSystemTheme } from './appShellApi';

const INITIAL_STATUS: SystemStatusUiDto = {
  worker: { online: false, state: 'OFFLINE', ageMs: null, pid: null, geminiKeyAvailable: false },
  latestBackup: null,
  backupCount: 0,
  vault: {
    initialized: false,
    unlocked: false,
    updatedAt: null,
    secrets: {
      GEMINI_API_KEY: { configured: false, maskedPreview: '' },
      UNPAYWALL_EMAIL: { configured: false, maskedPreview: '' },
      OPENCITATIONS_TOKEN: { configured: false, maskedPreview: '' },
      SEMANTIC_SCHOLAR_API_KEY: { configured: false, maskedPreview: '' },
    },
  },
  settings: {
    theme: 'light',
    unpaywallEnabled: false,
    unpaywallEmail: '',
    pdfishEnabled: false,
    pdfishBaseUrl: 'http://localhost:5000',
    automaticBackups: 'OFF',
    maxPdfSizeMb: 50,
  },
};

function applyThemeAttribute(theme: 'light' | 'dark'): void {
  const css = document.createElement('style');
  css.appendChild(document.createTextNode('*, *::before, *::after { transition: none !important; }'));
  document.head.appendChild(css);
  document.documentElement.setAttribute('data-theme', theme);
  void window.getComputedStyle(document.body).opacity;
  requestAnimationFrame(() => {
    if (document.head.contains(css)) document.head.removeChild(css);
  });
}

export function useAppShellStatus(isReadOnly: boolean) {
  const [systemStatus, setSystemStatus] = useState<SystemStatusUiDto>(INITIAL_STATUS);
  const [statusReady, setStatusReady] = useState(false);
  const pendingThemeRef = useRef<'light' | 'dark' | null>(null);

  const refreshSystemStatus = useCallback(async (): Promise<void> => {
    try {
      const data = await fetchSystemStatus();
      if (data) {
        setSystemStatus((prev) => {
          const sameSettings =
            prev.settings.theme === data.settings.theme &&
            prev.settings.unpaywallEnabled === data.settings.unpaywallEnabled &&
            prev.settings.unpaywallEmail === data.settings.unpaywallEmail &&
            prev.settings.pdfishEnabled === data.settings.pdfishEnabled &&
            prev.settings.pdfishBaseUrl === data.settings.pdfishBaseUrl &&
            prev.settings.automaticBackups === data.settings.automaticBackups &&
            prev.settings.maxPdfSizeMb === data.settings.maxPdfSizeMb;
          return sameSettings ? { ...data, settings: prev.settings } : data;
        });
        const currentAttrTheme = document.documentElement.getAttribute('data-theme');
        if (!pendingThemeRef.current && currentAttrTheme !== data.settings.theme) {
          applyThemeAttribute(data.settings.theme);
        }
      }
    } catch {
      // Offline / test fallback
    } finally {
      setStatusReady(true);
    }
  }, []);

  useEffect(() => {
    if (isReadOnly) {
      const savedTheme = safeStorageGet('slr.theme') === 'dark' ? 'dark' : 'light';
      applyThemeAttribute(savedTheme);
      setSystemStatus((prev) => ({ ...prev, settings: { ...prev.settings, theme: savedTheme } }));
      setStatusReady(true);
      return;
    }
    void refreshSystemStatus();
    const interval = setInterval(() => void refreshSystemStatus(), 2000);
    return () => clearInterval(interval);
  }, [isReadOnly, refreshSystemStatus]);

  const handleToggleTheme = async (): Promise<void> => {
    const currentTheme = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    const nextTheme = currentTheme === 'light' ? 'dark' : 'light';
    pendingThemeRef.current = nextTheme;
    applyThemeAttribute(nextTheme);
    safeStorageSet('slr.theme', nextTheme);
    setSystemStatus((prev) => ({ ...prev, settings: { ...prev.settings, theme: nextTheme } }));
    if (isReadOnly) {
      pendingThemeRef.current = null;
      return;
    }
    try {
      await patchSystemTheme(nextTheme);
    } catch {
      // Offline fallback
    } finally {
      pendingThemeRef.current = null;
    }
  };

  const handleStartWorker = () => {
    const isRestart = systemStatus.worker.online;
    toast.info(isRestart ? 'Restarting background worker...' : 'Starting background worker...');
    void controlBackgroundWorker(isRestart ? 'restart' : 'start')
      .then(async (res) => {
        if (res.ok) {
          await refreshSystemStatus();
          setTimeout(() => void refreshSystemStatus(), 1200);
          setTimeout(() => void refreshSystemStatus(), 2500);
          toast.success(isRestart ? 'Worker restarted' : 'Worker started');
        } else {
          toast.error(res.error ?? (isRestart ? 'Failed to restart worker' : 'Failed to start worker'));
        }
      })
      .catch(() => toast.error(isRestart ? 'Failed to restart worker' : 'Failed to start worker'));
  };

  const handleStopWorker = () => {
    toast.info('Stopping background worker...');
    void controlBackgroundWorker('stop')
      .then(async (res) => {
        if (res.ok) {
          await refreshSystemStatus();
          toast.success('Worker stopped');
        } else {
          toast.error('Failed to stop worker');
        }
      })
      .catch(() => toast.error('Failed to stop worker'));
  };

  return {
    systemStatus,
    setSystemStatus,
    statusReady,
    refreshSystemStatus,
    handleToggleTheme,
    handleStartWorker,
    handleStopWorker,
  };
}
