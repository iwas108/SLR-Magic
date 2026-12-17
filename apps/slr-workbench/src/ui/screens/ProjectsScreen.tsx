'use client';

import * as React from 'react';
import { Plus, Upload } from 'lucide-react';
import { AppShell } from '@/ui/shell/AppShell';
import { ScreenLayout } from '@/ui/layout/ScreenLayout';
import { Badge } from '@/ui/components/Badge';
import { Button } from '@/ui/components/Button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/ui/components/Sheet';
import { CreateProjectForm } from './CreateProjectForm';
import { ProjectListTable } from './projects/ProjectListTable';
import { RenameProjectSheet } from './projects/RenameProjectSheet';
import { DeleteProjectDialog } from './projects/DeleteProjectDialog';
import { useProjectsWorkbench } from './projects/useProjectsWorkbench';

export function ProjectsScreen(): React.ReactElement {
  const wb = useProjectsWorkbench();
  const importInputRef = React.useRef<HTMLInputElement>(null);

  return (
    <AppShell
      activeNavId="projects"
      activeProjectName={wb.activeProject?.name ?? null}
      onDataRestored={() => void wb.loadProjects()}
    >
      <ScreenLayout
        title="Projects"
        badge={
          <Badge variant="outline" className="text-xs">
            {wb.projects.length} {wb.projects.length === 1 ? 'project' : 'projects'}
          </Badge>
        }
        description="Manage review projects, encrypted vault keys, open-access retrieval parameters, and integrity-verified backups."
        primaryAction={{
          label: 'New project',
          icon: <Plus className="h-3.5 w-3.5" />,
          onClick: () => wb.setCreateSheetOpen(true),
        }}
        moreActions={[
          {
            label: 'Import .slr-archive',
            icon: <Upload className="h-3.5 w-3.5" />,
            onSelect: () => importInputRef.current?.click(),
            disabled: wb.busy,
          },
        ]}
      >
        <input
          ref={importInputRef}
          type="file"
          accept=".json,.slr,.slr-archive,.gz,.zip"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0] ?? null;
            e.currentTarget.value = '';
            void wb.handleImportArchive(file);
          }}
        />
        <div className="flex flex-col h-full overflow-hidden p-6 gap-4">
          {wb.error && (
            <div
              role="alert"
              className="p-3 rounded border border-status-exclude-border bg-status-exclude-bg text-status-exclude-fg text-sm shrink-0 flex items-center justify-between gap-2"
            >
              <span>{wb.error}</span>
              {wb.loadFailed && (
                <Button size="sm" variant="outline" onClick={() => void wb.loadProjects()}>
                  Retry
                </Button>
              )}
            </div>
          )}

          <div className="flex-1 min-h-0 overflow-y-auto rounded border border-default bg-surface shadow-xs">
            <ProjectListTable
              projects={wb.projects}
              activeProjectId={wb.activeProjectId}
              onSelectProject={wb.selectProject}
              onOpenCreate={() => wb.setCreateSheetOpen(true)}
              onOpenImport={() => importInputRef.current?.click()}
              onStartRename={(project) => {
                wb.setEditingProject(project);
                wb.setEditName(project.name);
                wb.setEditDescription(project.description);
                wb.setEditDomainContext(project.domainContext ?? 'general');
              }}
              onStartDelete={(project) => {
                wb.setDeletingProject(project);
                wb.setConfirmDeleteName('');
                wb.setDeleteLocalPdfs(false);
              }}
            />
          </div>
        </div>

        <Sheet open={wb.createSheetOpen} onOpenChange={wb.setCreateSheetOpen}>
          <SheetContent className="sm:max-w-md flex flex-col gap-4">
            <SheetHeader>
              <SheetTitle>New project</SheetTitle>
              <SheetDescription>
                Create a new systematic review project with its own protocol, database, and audit log.
              </SheetDescription>
            </SheetHeader>
            <div className="pt-2">
              <CreateProjectForm
                busy={wb.busy}
                onCreate={wb.handleCreate}
                onCancel={() => wb.setCreateSheetOpen(false)}
              />
            </div>
          </SheetContent>
        </Sheet>

        <RenameProjectSheet
          editingProject={wb.editingProject}
          editName={wb.editName}
          editDescription={wb.editDescription}
          editDomainContext={wb.editDomainContext}
          busy={wb.busy}
          onNameChange={wb.setEditName}
          onDescriptionChange={wb.setEditDescription}
          onDomainContextChange={wb.setEditDomainContext}
          onClose={() => wb.setEditingProject(null)}
          onSave={wb.handleSaveRename}
        />

        <DeleteProjectDialog
          deletingProject={wb.deletingProject}
          confirmDeleteName={wb.confirmDeleteName}
          deleteLocalPdfs={wb.deleteLocalPdfs}
          busy={wb.busy}
          onConfirmNameChange={wb.setConfirmDeleteName}
          onDeleteLocalPdfsChange={wb.setDeleteLocalPdfs}
          onCancel={() => {
            wb.setDeletingProject(null);
            wb.setConfirmDeleteName('');
            wb.setDeleteLocalPdfs(false);
          }}
          onConfirmDelete={wb.handleConfirmDelete}
        />
      </ScreenLayout>
    </AppShell>
  );
}
