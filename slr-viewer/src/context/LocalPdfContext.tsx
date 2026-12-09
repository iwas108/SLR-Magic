import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  isPdfFile,
  matchLocalPdfForPaper,
  type LocalPdfMatchResult,
} from '@/lib/local-pdf-matcher';

export interface LocalPdfContextValue {
  readonly folderPdfCount: number;
  readonly manualOverrideCount: number;
  readonly linkPdfFiles: (files: FileList | File[]) => number;
  readonly attachPaperPdf: (paperId: string, file: File) => boolean;
  readonly detachPaperPdf: (paperId: string) => void;
  readonly clearAllLocalPdfs: () => void;
  readonly resolvePaperPdf: (paper: Record<string, unknown> | null | undefined) => LocalPdfMatchResult | null;
}

const LocalPdfContext = createContext<LocalPdfContextValue | null>(null);

export interface LocalPdfProviderProps {
  readonly sessionKey: number | null;
  readonly children: React.ReactNode;
}

export function LocalPdfProvider({ sessionKey, children }: LocalPdfProviderProps): React.ReactElement {
  const [folderFilesByName, setFolderFilesByName] = useState<ReadonlyMap<string, File>>(() => new Map());
  const [manualFilesByPaperId, setManualFilesByPaperId] = useState<ReadonlyMap<string, File>>(() => new Map());
  const prevSessionKeyRef = useRef<number | null>(null);

  useEffect(() => {
    if (prevSessionKeyRef.current !== null && sessionKey !== prevSessionKeyRef.current) {
      setFolderFilesByName(new Map());
      setManualFilesByPaperId(new Map());
    }
    prevSessionKeyRef.current = sessionKey;
  }, [sessionKey]);

  const linkPdfFiles = useCallback((files: FileList | File[]): number => {
    const incoming = Array.from(files).filter((f) => isPdfFile(f));
    if (incoming.length === 0) return 0;

    setFolderFilesByName((prev) => {
      const next = new Map(prev);
      for (const file of incoming) {
        next.set(file.name.toLowerCase(), file);
      }
      return next;
    });
    return incoming.length;
  }, []);

  const attachPaperPdf = useCallback((paperId: string, file: File): boolean => {
    const trimmedId = paperId.trim();
    if (!trimmedId || !isPdfFile(file)) return false;

    setManualFilesByPaperId((prev) => {
      const next = new Map(prev);
      next.set(trimmedId, file);
      return next;
    });
    return true;
  }, []);

  const detachPaperPdf = useCallback((paperId: string): void => {
    const trimmedId = paperId.trim();
    if (!trimmedId) return;

    setManualFilesByPaperId((prev) => {
      if (!prev.has(trimmedId)) return prev;
      const next = new Map(prev);
      next.delete(trimmedId);
      return next;
    });
  }, []);

  const clearAllLocalPdfs = useCallback((): void => {
    setFolderFilesByName(new Map());
    setManualFilesByPaperId(new Map());
  }, []);

  const resolvePaperPdf = useCallback(
    (paper: Record<string, unknown> | null | undefined): LocalPdfMatchResult | null => {
      return matchLocalPdfForPaper(paper, folderFilesByName, manualFilesByPaperId);
    },
    [folderFilesByName, manualFilesByPaperId]
  );

  const value = useMemo<LocalPdfContextValue>(
    () => ({
      folderPdfCount: folderFilesByName.size,
      manualOverrideCount: manualFilesByPaperId.size,
      linkPdfFiles,
      attachPaperPdf,
      detachPaperPdf,
      clearAllLocalPdfs,
      resolvePaperPdf,
    }),
    [
      folderFilesByName.size,
      manualFilesByPaperId.size,
      linkPdfFiles,
      attachPaperPdf,
      detachPaperPdf,
      clearAllLocalPdfs,
      resolvePaperPdf,
    ]
  );

  return <LocalPdfContext.Provider value={value}>{children}</LocalPdfContext.Provider>;
}

export function useLocalPdfs(): LocalPdfContextValue {
  const ctx = useContext(LocalPdfContext);
  if (!ctx) {
    throw new Error('useLocalPdfs must be used within a LocalPdfProvider');
  }
  return ctx;
}
