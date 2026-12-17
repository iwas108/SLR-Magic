'use client';

import * as React from 'react';
import { Button } from '@/ui/components/Button';
import { Input } from '@/ui/components/Input';
import { Textarea } from '@/ui/components/Textarea';

export interface CreateProjectFormProps {
  readonly busy: boolean;
  readonly onCreate: (input: {
    readonly name: string;
    readonly description: string;
    readonly domainContext?: string;
  }) => Promise<boolean>;
  readonly onCancel?: () => void;
}

const DOMAIN_OPTIONS: ReadonlyArray<{ readonly value: string; readonly label: string }> = [
  { value: 'general', label: 'General / Custom Research Domain' },
  { value: 'computer_science_edge_ai', label: 'Computer Science & Edge AI' },
  { value: 'biomedical_clinical', label: 'Biomedical & Clinical Trials' },
  { value: 'environmental_agriculture', label: 'Environmental & Agriculture' },
  { value: 'social_sciences', label: 'Social Sciences & Policy' },
];

export function CreateProjectForm({
  busy,
  onCreate,
  onCancel,
}: CreateProjectFormProps): React.ReactElement {
  const [nameInput, setNameInput] = React.useState('');
  const [descriptionInput, setDescriptionInput] = React.useState('');
  const [domainContext, setDomainContext] = React.useState('general');

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    const ok = await onCreate({
      name: nameInput,
      description: descriptionInput,
      domainContext,
    });
    if (ok) {
      setNameInput('');
      setDescriptionInput('');
      setDomainContext('general');
    }
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <label
          htmlFor="project-name-input"
          className="text-xs font-medium text-primary"
        >
          Project name
        </label>
        <Input
          id="project-name-input"
          value={nameInput}
          onChange={(e) => setNameInput(e.target.value)}
          placeholder="e.g. Clinical Biomarkers in Sepsis Diagnosis"
          required
          autoFocus
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <label
          htmlFor="project-domain-select"
          className="text-xs font-medium text-primary"
        >
          Research domain context
        </label>
        <select
          id="project-domain-select"
          value={domainContext}
          onChange={(e) => setDomainContext(e.target.value)}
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
        <label
          htmlFor="project-description-input"
          className="text-xs font-medium text-primary"
        >
          Description (optional)
        </label>
        <Textarea
          id="project-description-input"
          rows={3}
          value={descriptionInput}
          onChange={(e) => setDescriptionInput(e.target.value)}
          placeholder="Protocol scope, research questions, or review notes..."
        />
      </div>

      <div className="flex items-center justify-end gap-2 pt-2">
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" disabled={busy}>
          Create project
        </Button>
      </div>
    </form>
  );
}
