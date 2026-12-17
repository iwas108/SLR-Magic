'use client';

import * as React from 'react';
import { ChevronDown, FolderKanban, Lock } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/ui/components/DropdownMenu';
import { safeStorageGet, safeStorageSet, WorkbenchLink } from '@/ui/lib/workbench-mode';

interface SwitcherProjectSummary {
  readonly id: string;
  readonly name: string;
  readonly domainContext?: string;
}

export function TopBarProjectSwitcher({
  activeProjectName,
  isReadOnly,
  onSelectProject,
}: {
  readonly activeProjectName: string | null;
  readonly isReadOnly: boolean;
  readonly onSelectProject?: (projectId: string) => void;
}): React.ReactElement {
  const [projects, setProjects] = React.useState<readonly SwitcherProjectSummary[]>([]);
  const activeProjectId = isReadOnly ? null : safeStorageGet('slr.activeProjectId');

  React.useEffect(() => {
    if (isReadOnly) return;
    let cancelled = false;
    fetch('/api/projects')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { projects?: SwitcherProjectSummary[] } | null) => {
        if (!cancelled && data?.projects) {
          setProjects(data.projects);
        }
      })
      .catch(() => {
        // Ignore offline/test fetch errors
      });
    return () => {
      cancelled = true;
    };
  }, [isReadOnly, activeProjectName]);

  if (isReadOnly) {
    return (
      <div className="flex items-center gap-1.5 px-2 py-1 text-xs">
        <span className="text-muted font-medium">Project:</span>
        <span className="text-sm font-medium text-primary truncate max-w-[200px]">
          {activeProjectName ?? 'Read-Only Archive'}
        </span>
      </div>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="flex items-center gap-1.5 px-2 py-1 rounded hover:bg-subtle text-left max-w-xs cursor-pointer border border-transparent hover:border-default transition-colors text-xs"
          aria-label={`Project: ${activeProjectName ?? 'Select project...'}. Click to switch project`}
        >
          <Lock className="h-3 w-3 text-accent shrink-0" />
          <span className="text-muted font-medium">Project:</span>
          <span className="text-sm font-medium text-primary truncate max-w-[180px]">
            {activeProjectName ?? 'Select project...'}
          </span>
          <ChevronDown className="h-3.5 w-3.5 text-muted shrink-0 opacity-60" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel>Isolated Project Workspaces</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <WorkbenchLink href="/" className="flex items-center gap-2 cursor-pointer">
            <FolderKanban className="h-4 w-4 text-muted" />
            <span>All Projects & Lock Screen</span>
          </WorkbenchLink>
        </DropdownMenuItem>
        {projects.length > 0 && <DropdownMenuSeparator />}
        {projects.slice(0, 8).map((p) => {
          const isCurrent = activeProjectId ? p.id === activeProjectId : p.name === activeProjectName;
          return (
            <DropdownMenuItem
              key={p.id}
              onClick={() => {
                if (onSelectProject) {
                  onSelectProject(p.id);
                  return;
                }
                safeStorageSet('slr.activeProjectId', p.id);
                window.dispatchEvent(new CustomEvent('slr:project-changed', { detail: { projectId: p.id } }));
                window.location.reload();
              }}
              className={`flex items-center justify-between gap-2 text-xs cursor-pointer ${isCurrent ? 'font-semibold text-accent' : ''}`}
            >
              <span className="truncate">{p.name}</span>
              <span className="text-muted shrink-0">
                {p.domainContext ?? 'general'}
              </span>
            </DropdownMenuItem>
          );
        })}
        {projects.length > 8 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <WorkbenchLink href="/" className="text-xs text-muted cursor-pointer">
                + {projects.length - 8} more projects…
              </WorkbenchLink>
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
