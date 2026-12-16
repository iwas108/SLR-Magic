'use client';

import { getWorkbenchSearchParams, workbenchNavigate } from '@/ui/lib/workbench-mode';

export function useRouter() {
  return {
    push: (url: string) => workbenchNavigate(url),
    replace: (url: string) => workbenchNavigate(url),
    back: () => window.history.back(),
  };
}

export function useSearchParams() {
  return getWorkbenchSearchParams();
}
