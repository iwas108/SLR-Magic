'use client';

import * as React from 'react';
import { Lock, FolderKanban, Plus } from 'lucide-react';
import { Button } from '@/ui/components/Button';

export interface ProjectLockItem {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly domainContext?: string;
}

export interface ProjectLockScreenProps {
  readonly projects: readonly ProjectLockItem[];
  readonly activeProjectId: string | null;
  readonly onSelectProject: (projectId: string) => void;
  readonly onRequestCreate?: () => void;
}

export function ProjectLockScreen({
  projects,
  activeProjectId,
  onSelectProject,
  onRequestCreate,
}: ProjectLockScreenProps): React.ReactElement {
  return (
    <div className="flex-1 flex items-center justify-center p-6 bg-canvas">
      <div className="w-full max-w-2xl rounded-lg border border-default bg-surface p-6 shadow-sm flex flex-col gap-5">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-4 rounded-md bg-subtle border border-default">
              <Lock className="h-5 w-5 text-accent" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-primary">
                Project Isolation Lock
              </h2>
              <p className="text-xs text-muted mt-0.5">
                Select a project workspace to lock database, full-text, and worker operations strictly to its scope.
              </p>
            </div>
          </div>
          {onRequestCreate && (
            <Button type="button" size="sm" onClick={onRequestCreate}>
              <Plus className="h-3.5 w-3.5 mr-1.5" />
              New Project
            </Button>
          )}
        </div>

        {projects.length === 0 ? (
          <div className="rounded border border-dashed border-default p-6 text-center text-xs text-muted">
            No isolated projects found yet. Create a project to initialize its protocol and workspace.
          </div>
        ) : (
          <div className="flex flex-col gap-2 max-h-80 overflow-y-auto">
            {projects.map((p) => {
              const isSelected = p.id === activeProjectId;
              return (
                <div
                  key={p.id}
                  className={`flex items-center justify-between gap-3 p-3 rounded border transition-colors ${
                    isSelected
                      ? 'border-accent bg-subtle'
                      : 'border-default bg-canvas hover:bg-subtle'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <FolderKanban className="h-4 w-4 text-muted shrink-0" />
                      <span className="text-sm font-medium text-primary truncate">
                        {p.name}
                      </span>
                      <span className="text-xs px-2 py-0.5 rounded bg-subtle border border-default text-muted shrink-0">
                        {p.domainContext ?? 'general'}
                      </span>
                    </div>
                    {p.description && (
                      <p className="text-xs text-muted mt-1 truncate pl-6">
                        {p.description}
                      </p>
                    )}
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant={isSelected ? 'default' : 'outline'}
                    onClick={() => onSelectProject(p.id)}
                  >
                    {isSelected ? 'Active' : 'Lock & Enter'}
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
