'use client';

import * as React from 'react';
import { toast } from '@/ui/components/Sonner';
import type { ProjectDto } from '@/ui/types';
import {
  createProjectRequest,
  deleteProjectRequest,
  fetchAllProjects,
  importArchiveStandaloneRequest,
  renameProjectRequest,
} from './projectsApi';

export function useProjectsWorkbench() {
  const [projects, setProjects] = React.useState<ReadonlyArray<ProjectDto>>([]);
  const [activeProjectId, setActiveProjectId] = React.useState<string | null>(null);
  const [createSheetOpen, setCreateSheetOpen] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [loadFailed, setLoadFailed] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  const [editingProject, setEditingProject] = React.useState<ProjectDto | null>(null);
  const [editName, setEditName] = React.useState('');
  const [editDescription, setEditDescription] = React.useState('');
  const [editDomainContext, setEditDomainContext] = React.useState('general');

  const [deletingProject, setDeletingProject] = React.useState<ProjectDto | null>(null);
  const [confirmDeleteName, setConfirmDeleteName] = React.useState('');
  const [deleteLocalPdfs, setDeleteLocalPdfs] = React.useState(false);

  const selectProject = React.useCallback((id: string) => {
    setActiveProjectId(id);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('slr.activeProjectId', id);
      window.dispatchEvent(new CustomEvent('slr:project-changed', { detail: { projectId: id } }));
    }
  }, []);

  const loadProjects = React.useCallback(async (): Promise<void> => {
    const list = await fetchAllProjects();
    if (!list) {
      setLoadFailed(true);
      setError('Failed to load projects from the server.');
      return;
    }
    setLoadFailed(false);
    setProjects(list);
    setActiveProjectId((prev) => {
      const saved = typeof window !== 'undefined' ? window.localStorage.getItem('slr.activeProjectId') : null;
      const next =
        (saved && list.some((p) => p.id === saved) ? saved : null) ??
        (prev && list.some((p) => p.id === prev) ? prev : null) ??
        list[0]?.id ??
        null;
      if (typeof window !== 'undefined') {
        if (next) window.localStorage.setItem('slr.activeProjectId', next);
        else window.localStorage.removeItem('slr.activeProjectId');
      }
      return next;
    });
  }, []);

  React.useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  const handleCreate = async (input: {
    readonly name: string;
    readonly description: string;
    readonly domainContext?: string;
    readonly starterTemplateId?: string;
  }): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      const res = await createProjectRequest(input);
      if (!res.project) {
        setError(res.error ?? 'Failed to create project.');
        return false;
      }
      selectProject(res.project.id);
      setCreateSheetOpen(false);
      toast.success(`Created project "${res.project.name}"`);
      await loadProjects();
      return true;
    } finally {
      setBusy(false);
    }
  };

  const handleSaveRename = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!editingProject) return;
    setBusy(true);
    setError(null);
    try {
      const res = await renameProjectRequest(editingProject.id, {
        name: editName,
        description: editDescription,
        domainContext: editDomainContext,
      });
      if (!res.project) {
        setError(res.error ?? `Failed to update project (id: ${editingProject.id}).`);
        return;
      }
      toast.success(`Updated project "${res.project.name}"`);
      setEditingProject(null);
      await loadProjects();
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDelete = async (): Promise<void> => {
    if (!deletingProject) return;
    const target = deletingProject;
    const removePdfs = deleteLocalPdfs;
    setDeletingProject(null);
    setConfirmDeleteName('');
    setDeleteLocalPdfs(false);
    setBusy(true);
    setError(null);
    try {
      const res = await deleteProjectRequest(target.id, removePdfs);
      if (!res.ok) {
        setError(res.error ?? `Failed to delete project (id: ${target.id}).`);
        return;
      }
      toast.success(`Deleted project "${target.name}"`);
      await loadProjects();
    } finally {
      setBusy(false);
    }
  };

  const handleImportArchive = async (file: File | null): Promise<void> => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const res = await importArchiveStandaloneRequest(file);
      if (!res.ok || !res.projectId) {
        setError(res.error ?? 'Failed to import .slr-archive v2.0.');
        return;
      }
      selectProject(res.projectId);
      const pdfNote = res.importedPdfs ? `, ${res.importedPdfs} PDFs` : '';
      toast.success(`Imported archive (${res.importedRecords ?? 0} records${pdfNote})`);
      await loadProjects();
    } finally {
      setBusy(false);
    }
  };

  const activeProject = projects.find((p) => p.id === activeProjectId) ?? null;

  return {
    projects, activeProjectId, selectProject, activeProject,
    createSheetOpen, setCreateSheetOpen, error, loadFailed, busy,
    editingProject, setEditingProject, editName, setEditName, editDescription, setEditDescription,
    editDomainContext, setEditDomainContext,
    deletingProject, setDeletingProject, confirmDeleteName, setConfirmDeleteName,
    deleteLocalPdfs, setDeleteLocalPdfs,
    loadProjects, handleCreate, handleSaveRename, handleConfirmDelete, handleImportArchive,
  };
}
