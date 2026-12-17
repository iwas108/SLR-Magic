'use client';

import React, { createContext, useContext } from 'react';
import Link from 'next/link';

export interface WorkbenchArchiveMeta {
  readonly projectName: string;
  readonly protocolSemver: string;
  readonly codebookVersion: string;
  readonly variant: 'full' | 'light';
  readonly exportedAt: string;
  readonly dataBlockSha256: string;
  readonly withheldRecordCount: number;
  readonly includeHumanNotes: boolean;
  readonly recordCount: number;
  readonly studyCount: number;
}

export const READONLY_ALLOWED_SCREENS = [
  'reports',
  'journey',
  'anatomy',
  'protocol',
  'records',
  'review',
  'coding',
] as const;

export type ReadOnlyAllowedScreen = (typeof READONLY_ALLOWED_SCREENS)[number];

export interface WorkbenchModeContextValue {
  readonly mode: 'live' | 'readonly';
  readonly isReadOnly: boolean;
  readonly hasEmbeddedPdfs?: boolean;
  readonly archiveMeta: WorkbenchArchiveMeta | null;
  readonly archiveMetaLoaded?: boolean;
  readonly activeScreen?: string;
  readonly brandLabel?: string;
  readonly onSwitchSnapshot?: () => void;
  readonly onExportSnapshot?: () => void;
  readonly navigate?: (url: string) => void;
}

const WorkbenchModeContext = createContext<WorkbenchModeContextValue>({
  mode: 'live',
  isReadOnly: false,
  archiveMeta: null,
});

const memoryStorageFallback = new Map<string, string>();

export function isReadOnlyEnvironment(): boolean {
  if (typeof globalThis !== 'undefined') {
    const g = globalThis as unknown as { __SLR_READONLY_MODE__?: boolean };
    if (g.__SLR_READONLY_MODE__ === true) return true;
  }
  if (typeof window !== 'undefined' && window.location?.protocol === 'file:') {
    return true;
  }
  return false;
}

export function safeStorageGet(key: string): string | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(key);
    }
  } catch {
    // Opaque file:// origin or restricted storage
  }
  return memoryStorageFallback.get(key) ?? null;
}

export function safeStorageSet(key: string, value: string): void {
  memoryStorageFallback.set(key, value);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, value);
    }
  } catch {
    // Opaque file:// origin or restricted storage
  }
}

export function getWorkbenchSearchParams(): URLSearchParams {
  if (typeof window === 'undefined') return new URLSearchParams();
  if (isReadOnlyEnvironment()) {
    const hash = window.location.hash || '';
    const qIdx = hash.indexOf('?');
    return new URLSearchParams(qIdx >= 0 ? hash.slice(qIdx + 1) : '');
  }
  return new URLSearchParams(window.location.search);
}

export function syncWorkbenchSearchParams(params: URLSearchParams): void {
  if (typeof window === 'undefined') return;
  const qs = params.toString();
  if (isReadOnlyEnvironment()) {
    const targetHash = qs ? `#/?${qs}` : '#/';
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
    return;
  }
  try {
    window.history.replaceState(null, '', qs ? `?${qs}` : '/');
  } catch {
    // ignore history errors
  }
}

export function workbenchNavigate(url: string): void {
  if (typeof window === 'undefined') return;
  if (isReadOnlyEnvironment()) {
    const normalized = url.startsWith('#') ? url : `#${url.startsWith('/') ? url : `/${url}`}`;
    window.location.hash = normalized;
    window.dispatchEvent(new CustomEvent('slr:workbench-navigate', { detail: { url: normalized } }));
    return;
  }
  window.location.href = url;
}

export async function workbenchDownload(url: string, fallbackFilename = 'export.csv'): Promise<void> {
  if (typeof window === 'undefined') return;
  if (!isReadOnlyEnvironment()) {
    window.location.href = url;
    return;
  }
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Download failed (${res.status})`);
  }
  const blob = await res.blob();
  const disp = res.headers.get('Content-Disposition') ?? '';
  const match = /filename="?([^";\n]+)"?/i.exec(disp);
  const filename = match?.[1] ?? fallbackFilename;
  const objUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(objUrl), 1000);
}

export function WorkbenchModeProvider({
  mode,
  hasEmbeddedPdfs = false,
  archiveMeta,
  activeScreen,
  brandLabel,
  onSwitchSnapshot,
  onExportSnapshot,
  navigate,
  children,
}: {
  readonly mode: 'live' | 'readonly';
  readonly hasEmbeddedPdfs?: boolean;
  readonly archiveMeta: WorkbenchArchiveMeta | null;
  readonly activeScreen?: string;
  readonly brandLabel?: string;
  readonly onSwitchSnapshot?: () => void;
  readonly onExportSnapshot?: () => void;
  readonly navigate?: (url: string) => void;
  readonly children: React.ReactNode;
}): React.ReactElement {
  return (
    <WorkbenchModeContext.Provider
      value={{
        mode,
        isReadOnly: mode === 'readonly',
        hasEmbeddedPdfs,
        archiveMeta,
        activeScreen,
        brandLabel,
        onSwitchSnapshot,
        onExportSnapshot,
        navigate,
      }}
    >
      {children}
    </WorkbenchModeContext.Provider>
  );
}

export function useWorkbenchMode(): WorkbenchModeContextValue {
  return useContext(WorkbenchModeContext);
}

export interface WorkbenchLinkProps extends React.AnchorHTMLAttributes<HTMLAnchorElement> {
  readonly href: string;
}

export function WorkbenchLink({ href, onClick, children, ...rest }: WorkbenchLinkProps): React.ReactElement {
  const { isReadOnly, navigate } = useWorkbenchMode();
  const readOnly = isReadOnly || isReadOnlyEnvironment();
  if (!readOnly) {
    return (
      <Link href={href} onClick={onClick} {...rest}>
        {children}
      </Link>
    );
  }
  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented) return;
    e.preventDefault();
    if (navigate) {
      navigate(href);
    } else {
      workbenchNavigate(href);
    }
  };

  return (
    <a href={href} onClick={handleClick} {...rest}>
      {children}
    </a>
  );
}
