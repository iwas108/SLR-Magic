'use client';

import * as React from 'react';
import { MoreHorizontal, Trash2, Edit3, FolderKanban, Plus, Sliders, Upload, Search } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/ui/components/Button';
import { Badge } from '@/ui/components/Badge';
import { Input } from '@/ui/components/Input';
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
  readonly onOpenImport?: () => void;
  readonly onStartRename: (project: ProjectDto) => void;
  readonly onStartDelete: (project: ProjectDto) => void;
}

export function ProjectListTable({
  projects,
  activeProjectId,
  onSelectProject,
  onOpenCreate,
  onOpenImport,
  onStartRename,
  onStartDelete,
}: ProjectListTableProps): React.ReactElement {
  const [query, setQuery] = React.useState('');

  if (projects.length === 0) {
    return (
      <div className="p-12 text-center flex flex-col items-center justify-center gap-3">
        <div className="h-12 w-12 rounded-full bg-subtle border border-default flex items-center justify-center text-muted">
          <FolderKanban className="h-6 w-6" />
        </div>
        <div className="flex flex-col gap-1 max-w-sm">
          <h2 className="text-base font-semibold text-primary">No projects exist yet</h2>
          <p className="text-xs text-muted leading-relaxed">
            Create a new review project or import an existing `.slr-archive` v2.0 bundle.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2 mt-2">
          <Button size="sm" onClick={onOpenCreate} className="text-xs gap-1.5">
            <Plus className="h-3.5 w-3.5" />
            <span>New project</span>
          </Button>
          {onOpenImport && (
            <Button size="sm" variant="outline" onClick={onOpenImport} className="text-xs gap-1.5">
              <Upload className="h-3.5 w-3.5" />
              <span>Import .slr-archive</span>
            </Button>
          )}
        </div>
      </div>
    );
  }

  const needle = query.trim().toLowerCase();
  const filtered = needle
    ? projects.filter(
        (p) =>
          p.name.toLowerCase().includes(needle) ||
          (p.description ?? '').toLowerCase().includes(needle) ||
          (p.domainContext ?? '').toLowerCase().includes(needle) ||
          p.id.toLowerCase().includes(needle)
      )
    : projects;

  return (
    <div className="flex flex-col">
      {projects.length > 3 && (
        <div className="p-3 border-b border-default flex items-center gap-2 bg-subtle/40">
          <Search className="h-3.5 w-3.5 text-muted shrink-0" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter projects by name, domain, or ID..."
            className="h-7 text-xs max-w-xs"
          />
          <span className="text-xs text-muted ml-auto">
            {filtered.length} / {projects.length}
          </span>
        </div>
      )}
      <table className="w-full text-left text-sm border-collapse" role="table">
        <caption className="sr-only">Review projects</caption>
        <thead className="sticky top-0 bg-subtle border-b border-default select-none z-10">
          <tr>
            <th scope="col" className="p-3 text-xs font-semibold text-muted uppercase tracking-wider">Project Name</th>
            <th scope="col" className="p-3 text-xs font-semibold text-muted uppercase tracking-wider">Domain</th>
            <th scope="col" className="p-3 text-xs font-semibold text-muted uppercase tracking-wider">Protocol</th>
            <th scope="col" className="p-3 text-xs font-semibold text-muted uppercase tracking-wider">Records</th>
            <th scope="col" className="p-3 text-xs font-semibold text-muted uppercase tracking-wider">Project ID</th>
            <th scope="col" className="p-3 text-xs font-semibold text-muted uppercase tracking-wider">Last Updated</th>
            <th scope="col" className="p-3 text-xs font-semibold text-muted uppercase tracking-wider text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-default">
          {filtered.map((project) => {
            const isActive = project.id === activeProjectId;
            return (
              <tr
                key={project.id}
                onClick={() => onSelectProject(project.id)}
                className={`transition-colors cursor-pointer hover:bg-subtle/70 ${isActive ? 'bg-subtle/50' : ''}`}
              >
                <td className="p-3 font-medium text-primary">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-primary">{project.name}</span>
                    {isActive && <Badge variant="include" className="text-xs">Active</Badge>}
                  </div>
                  {project.description && (
                    <p className="text-xs text-muted max-w-xs truncate mt-0.5">{project.description}</p>
                  )}
                </td>
                <td className="p-3 text-xs text-muted whitespace-nowrap">{project.domainContext ?? 'general'}</td>
                <td className="p-3 text-xs whitespace-nowrap">
                  {project.activeProtocolSemver ? (
                    <Badge variant={project.activeProtocolStatus === 'FROZEN' ? 'include' : 'outline'} className="text-xs font-mono">
                      v{project.activeProtocolSemver} {project.activeProtocolStatus ?? ''}
                    </Badge>
                  ) : (
                    <span className="text-muted">None</span>
                  )}
                </td>
                <td className="p-3 text-xs font-mono text-muted">{project.recordCount ?? '—'}</td>
                <td className="p-3"><ProjectIdChip id={project.id} /></td>
                <td className="p-3 text-xs text-muted whitespace-nowrap">{formatReadableDateTime(project.updatedAt)}</td>
                <td className="p-3 text-right" onClick={(e) => e.stopPropagation()}>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" aria-label={`More actions for project ${project.name}`} className="h-8 w-8 text-muted hover:text-primary">
                        <MoreHorizontal className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-44">
                      <DropdownMenuItem asChild>
                        <Link href="/?screen=protocol&tab=workflow" onClick={() => onSelectProject(project.id)}>
                          <Sliders className="h-3.5 w-3.5 mr-2 text-muted" />
                          <span>Configure Workflow</span>
                        </Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={(e) => { e.preventDefault(); onStartRename(project); }}>
                        <Edit3 className="h-3.5 w-3.5 mr-2 text-muted" />
                        <span>Rename &amp; Edit</span>
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        onSelect={(e) => { e.preventDefault(); onStartDelete(project); }}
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
    </div>
  );
}
