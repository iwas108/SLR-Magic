'use client';

import * as React from 'react';
import { Button } from '@/ui/components/Button';
import { Input } from '@/ui/components/Input';
import { Textarea } from '@/ui/components/Textarea';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/ui/components/Sheet';
import { DOMAIN_OPTIONS } from '../CreateProjectForm';
import type { ProjectDto } from '@/ui/types';

export interface RenameProjectSheetProps {
  readonly editingProject: ProjectDto | null;
  readonly editName: string;
  readonly editDescription: string;
  readonly editDomainContext: string;
  readonly busy: boolean;
  readonly onNameChange: (val: string) => void;
  readonly onDescriptionChange: (val: string) => void;
  readonly onDomainContextChange: (val: string) => void;
  readonly onClose: () => void;
  readonly onSave: (e: React.FormEvent) => Promise<void>;
}

export function RenameProjectSheet({
  editingProject,
  editName,
  editDescription,
  editDomainContext,
  busy,
  onNameChange,
  onDescriptionChange,
  onDomainContextChange,
  onClose,
  onSave,
}: RenameProjectSheetProps): React.ReactElement {
  return (
    <Sheet
      open={editingProject !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent className="sm:max-w-md flex flex-col gap-4">
        <SheetHeader>
          <SheetTitle>Rename &amp; edit project</SheetTitle>
          <SheetDescription>Update the display title, domain context, and scope description for this project.</SheetDescription>
        </SheetHeader>
        <form onSubmit={onSave} className="flex flex-col gap-4 pt-2">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="rename-project-name" className="text-xs font-medium text-primary">
              Project name
            </label>
            <Input
              id="rename-project-name"
              value={editName}
              onChange={(e) => onNameChange(e.target.value)}
              required
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="rename-project-domain" className="text-xs font-medium text-primary">
              Research domain context
            </label>
            <select
              id="rename-project-domain"
              value={editDomainContext}
              onChange={(e) => onDomainContextChange(e.target.value)}
              className="h-9 rounded-md border border-default bg-canvas px-3 text-sm text-primary"
            >
              {DOMAIN_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="rename-project-desc" className="text-xs font-medium text-primary">
              Description
            </label>
            <Textarea
              id="rename-project-desc"
              rows={3}
              value={editDescription}
              onChange={(e) => onDescriptionChange(e.target.value)}
            />
          </div>
          <div className="flex items-center justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              Save changes
            </Button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
