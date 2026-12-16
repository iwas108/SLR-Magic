'use client';

import * as React from 'react';
import { MoreHorizontal, Trash2, Edit3, FolderKanban, Plus, Sliders } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/ui/components/Button';
import { Badge } from '@/ui/components/Badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/ui/components/DropdownMenu';
import { formatReadableDateTime } from '@/ui/lib/utils';
import { ProjectIdChip } from './ProjectIdChip';
import type { ProjectDto } from '@/ui/types';

export interface ProjectListTableProps {
  readonly projects: ReadonlyArray<ProjectDto>;
  readonly activeProjectId: string | null;
  readonly onSelectProject: (id: string) => void;
  readonly onOpenCreate: () => void;
  readonly onStartRename: (project: ProjectDto) => void;
  readonly onStartDelete: (project: ProjectDto) => void;
}

export function ProjectListTable({
  projects,
  activeProjectId,
  onSelectProject,
  onOpenCreate,
  onStartRename,
  onStartDelete,
}: ProjectListTableProps): React.ReactElement {
  if (projects.length === 0) {
    return (
      <div className="p-12 text-center flex flex-col items-center justify-center gap-3">
        <div className="h-12 w-12 rounded-full bg-subtle border border-default flex items-center justify-center text-muted">
          <FolderKanban className="h-6 w-6" />
        </div>
        <div className="flex flex-col gap-1 max-w-sm">
          <h2 className="text-base font-semibold text-primary">No projects exist yet</h2>
          <p className="text-xs text-muted leading-relaxed">
            No projects exist yet. Create a project above to begin a systematic review.
          </p>
        </div>
        <Button
          size="sm"
          onClick={onOpenCreate}
          className="mt-2 text-xs gap-1.5"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>New project</span>
        </Button>
      </div>
    );
  }

  return (
    <table className="w-full text-left text-sm border-collapse" role="table">
      <caption className="sr-only">Review projects</caption>
      <thead className="sticky top-0 bg-subtle border-b border-default select-none z-10">
        <tr>
          <th scope="col" className="p-3 text-xs font-semibold text-muted uppercase tracking-wider">
            Project Name
          </th>
          <th scope="col" className="p-3 text-xs font-semibold text-muted uppercase tracking-wider">
            Description
          </th>
          <th scope="col" className="p-3 text-xs font-semibold text-muted uppercase tracking-wider">
            Project ID
          </th>
          <th scope="col" className="p-3 text-xs font-semibold text-muted uppercase tracking-wider">
            Last Updated
          </th>
          <th scope="col" className="p-3 text-xs font-semibold text-muted uppercase tracking-wider text-right">
            Actions
          </th>
        </tr>
      </thead>
      <tbody className="divide-y divide-default">
        {projects.map((project) => {
          const isActive = project.id === activeProjectId;
          return (
            <tr
              key={project.id}
              onClick={() => onSelectProject(project.id)}
              className={`transition-colors cursor-pointer hover:bg-subtle/70 ${
                isActive ? 'bg-subtle/50' : ''
              }`}
            >
              <td className="p-3 font-medium text-primary">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-primary">{project.name}</span>
                  {isActive && (
                    <Badge variant="include" className="text-xs">
                      Active
                    </Badge>
                  )}
                </div>
              </td>
              <td className="p-3 text-xs text-muted max-w-xs truncate">
                {project.description || '—'}
              </td>
              <td className="p-3">
                <ProjectIdChip id={project.id} />
              </td>
              <td className="p-3 text-xs text-muted whitespace-nowrap">
                {formatReadableDateTime(project.updatedAt)}
              </td>
              <td className="p-3 text-right" onClick={(e) => e.stopPropagation()}>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`More actions for project ${project.name}`}
                      className="h-8 w-8 text-muted hover:text-primary"
                    >
                      <MoreHorizontal className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-44">
                    <DropdownMenuItem asChild>
                      <Link
                        href="/?screen=protocol&tab=workflow"
                        onClick={() => onSelectProject(project.id)}
                      >
                        <Sliders className="h-3.5 w-3.5 mr-2 text-muted" />
                        <span>Configure Workflow</span>
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onSelect={(e) => {
                        e.preventDefault();
                        onStartRename(project);
                      }}
                    >
                      <Edit3 className="h-3.5 w-3.5 mr-2 text-muted" />
                      <span>Rename</span>
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onSelect={(e) => {
                        e.preventDefault();
                        onStartDelete(project);
                      }}
                      className="text-status-exclude-fg focus:text-status-exclude-fg focus:bg-status-exclude-bg"
                    >
                      <Trash2 className="h-3.5 w-3.5 mr-2" />
                      <span>Delete</span>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
