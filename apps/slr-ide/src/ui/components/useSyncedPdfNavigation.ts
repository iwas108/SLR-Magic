import { useEffect, useRef, type RefObject } from 'react';

export function useSyncedPdfNavigation(params: {
  readonly currentPage: number;
  readonly setCurrentPage: React.Dispatch<React.SetStateAction<number>>;
  readonly controlledPage?: number | null;
  readonly onPageChange?: (page: number) => void;
  readonly scrollRatio?: number | null;
  readonly scrollContainerRef: RefObject<HTMLDivElement | null>;
}) {
  const { currentPage, setCurrentPage, controlledPage, onPageChange, scrollRatio, scrollContainerRef } = params;
  const prevControlledPageRef = useRef<number | null | undefined>(controlledPage);
  const prevCurrentPageRef = useRef<number>(currentPage);
  const isSyncingScrollRef = useRef<boolean>(false);

  useEffect(() => {
    if (controlledPage === prevControlledPageRef.current) return;
    prevControlledPageRef.current = controlledPage;
    if (controlledPage && controlledPage >= 1 && controlledPage !== currentPage) {
      prevCurrentPageRef.current = controlledPage;
      setCurrentPage(controlledPage);
    }
  }, [controlledPage, currentPage, setCurrentPage]);

  useEffect(() => {
    if (currentPage === prevCurrentPageRef.current) return;
    prevCurrentPageRef.current = currentPage;
    onPageChange?.(currentPage);
  }, [currentPage, onPageChange]);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || scrollRatio === undefined || scrollRatio === null) return;
    const maxScroll = el.scrollHeight - el.clientHeight;
    if (maxScroll <= 0) return;
    const targetTop = Math.round(scrollRatio * maxScroll);
    if (Math.abs(el.scrollTop - targetTop) <= 2) return;
    isSyncingScrollRef.current = true;
    el.scrollTop = targetTop;
    requestAnimationFrame(() => { isSyncingScrollRef.current = false; });
  }, [scrollRatio, scrollContainerRef]);

  return isSyncingScrollRef;
}
