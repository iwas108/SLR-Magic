'use client';

import * as React from 'react';
import { Button } from '@/ui/components/Button';
import { Input } from '@/ui/components/Input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/ui/components/Dialog';
import type { ProjectDto } from '@/ui/types';

export interface DeleteProjectDialogProps {
  readonly deletingProject: ProjectDto | null;
  readonly confirmDeleteName: string;
  readonly busy: boolean;
  readonly onConfirmNameChange: (val: string) => void;
  readonly onCancel: () => void;
  readonly onConfirmDelete: () => Promise<void>;
}

export function DeleteProjectDialog({
  deletingProject,
  confirmDeleteName,
  busy,
  onConfirmNameChange,
  onCancel,
  onConfirmDelete,
}: DeleteProjectDialogProps): React.ReactElement {
  return (
    <Dialog
      open={deletingProject !== null}
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete project</DialogTitle>
          <DialogDescription>
            Permanently delete project &ldquo;{deletingProject?.name}&rdquo; and all associated records? This action cannot be undone unless you restore from a backup.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-2 py-2">
          <label htmlFor="confirm-delete-project-name" className="text-xs text-muted">
            To confirm deletion, type the project name{' '}
            <span className="font-semibold text-primary select-all">
              {deletingProject?.name}
            </span>
            :
          </label>
          <Input
            id="confirm-delete-project-name"
            value={confirmDeleteName}
            onChange={(e) => onConfirmNameChange(e.target.value)}
            placeholder={deletingProject?.name ?? ''}
            autoFocus
          />
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            disabled={busy || confirmDeleteName.trim() !== deletingProject?.name.trim()}
            onClick={() => void onConfirmDelete()}
          >
            Delete project
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
