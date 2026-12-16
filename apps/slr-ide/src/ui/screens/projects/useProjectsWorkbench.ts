'use client';

import * as React from 'react';
import { toast } from '@/ui/components/Sonner';
import type { ProjectDto } from '@/ui/types';
import {
  createProjectRequest,
  deleteProjectRequest,
  fetchAllProjects,
  renameProjectRequest,
} from './projectsApi';

export function useProjectsWorkbench() {
  const [projects, setProjects] = React.useState<ReadonlyArray<ProjectDto>>([]);
  const [activeProjectId, setActiveProjectId] = React.useState<string | null>(null);
  const [createSheetOpen, setCreateSheetOpen] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const [editingProject, setEditingProject] = React.useState<ProjectDto | null>(null);
  const [editName, setEditName] = React.useState('');
  const [editDescription, setEditDescription] = React.useState('');

  const [deletingProject, setDeletingProject] = React.useState<ProjectDto | null>(null);
  const [confirmDeleteName, setConfirmDeleteName] = React.useState('');

  const loadProjects = React.useCallback(async (): Promise<void> => {
    const list = await fetchAllProjects();
    if (!list) return;
    setProjects(list);
    setActiveProjectId((prev) => {
      const saved = typeof window !== 'undefined' ? window.localStorage.getItem('slr.activeProjectId') : null;
      const next =
        (saved && list.some((p) => p.id === saved) ? saved : null) ??
        (prev && list.some((p) => p.id === prev) ? prev : null) ??
        list[0]?.id ??
        null;
      if (next && typeof window !== 'undefined') {
        window.localStorage.setItem('slr.activeProjectId', next);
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
  }): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      const res = await createProjectRequest(input);
      if (!res.project) {
        setError(res.error ?? 'Failed to create project.');
        return false;
      }
      if (typeof window !== 'undefined') {
        window.localStorage.setItem('slr.activeProjectId', res.project.id);
      }
      setActiveProjectId(res.project.id);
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
      });
      if (!res.project) {
        setError(res.error ?? `Failed to update project (id: ${editingProject.id}).`);
        return;
      }
      toast.success(`Renamed project to "${res.project.name}"`);
      setEditingProject(null);
      await loadProjects();
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDelete = async (): Promise<void> => {
    if (!deletingProject) return;
    const target = deletingProject;
    setDeletingProject(null);
    setConfirmDeleteName('');
    setBusy(true);
    setError(null);
    try {
      const res = await deleteProjectRequest(target.id);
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

  const activeProject = projects.find((p) => p.id === activeProjectId) ?? null;

  return {
    projects, activeProjectId, setActiveProjectId, activeProject,
    createSheetOpen, setCreateSheetOpen, error, busy,
    editingProject, setEditingProject, editName, setEditName, editDescription, setEditDescription,
    deletingProject, setDeletingProject, confirmDeleteName, setConfirmDeleteName,
    loadProjects, handleCreate, handleSaveRename, handleConfirmDelete,
  };
}
