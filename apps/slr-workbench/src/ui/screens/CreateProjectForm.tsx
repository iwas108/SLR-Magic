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
    readonly starterTemplateId?: string;
  }) => Promise<boolean>;
  readonly onCancel?: () => void;
}

export const DOMAIN_OPTIONS: ReadonlyArray<{ readonly value: string; readonly label: string; readonly defaultTemplate: string }> = [
  { value: 'general', label: 'General / Custom Research Domain', defaultTemplate: 'blank_generic' },
  { value: 'computer_science_edge_ai', label: 'Computer Science & Edge AI', defaultTemplate: 'cs_engineering' },
  { value: 'biomedical_clinical', label: 'Biomedical & Clinical Trials', defaultTemplate: 'pico_clinical' },
  { value: 'environmental_agriculture', label: 'Environmental & Agriculture', defaultTemplate: 'blank_generic' },
  { value: 'social_sciences', label: 'Social Sciences & Policy', defaultTemplate: 'social_science' },
];

const STARTER_TEMPLATE_OPTIONS: ReadonlyArray<{ readonly value: string; readonly label: string }> = [
  { value: '', label: 'None (choose later on Protocol screen)' },
  { value: 'blank_generic', label: 'Blank Generic SLR Template' },
  { value: 'pico_clinical', label: 'Clinical / PICO Systematic Review' },
  { value: 'cs_engineering', label: 'CS / Software & Systems Engineering' },
  { value: 'social_science', label: 'Social Science / Scoping Review' },
];

export function CreateProjectForm({
  busy,
  onCreate,
  onCancel,
}: CreateProjectFormProps): React.ReactElement {
  const [nameInput, setNameInput] = React.useState('');
  const [descriptionInput, setDescriptionInput] = React.useState('');
  const [domainContext, setDomainContext] = React.useState('general');
  const [starterTemplateId, setStarterTemplateId] = React.useState('');

  const handleDomainChange = (nextDomain: string) => {
    setDomainContext(nextDomain);
    if (starterTemplateId) {
      const matched = DOMAIN_OPTIONS.find((d) => d.value === nextDomain)?.defaultTemplate ?? 'blank_generic';
      setStarterTemplateId(matched);
    }
  };

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    const ok = await onCreate({
      name: nameInput,
      description: descriptionInput,
      domainContext,
      starterTemplateId: starterTemplateId || undefined,
    });
    if (ok) {
      setNameInput('');
      setDescriptionInput('');
      setDomainContext('general');
      setStarterTemplateId('');
    }
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <label htmlFor="project-name-input" className="text-xs font-medium text-primary">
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
        <label htmlFor="project-domain-select" className="text-xs font-medium text-primary">
          Research domain context
        </label>
        <select
          id="project-domain-select"
          value={domainContext}
          onChange={(e) => handleDomainChange(e.target.value)}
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
        <label htmlFor="project-template-select" className="text-xs font-medium text-primary">
          Initial protocol starter template (optional)
        </label>
        <select
          id="project-template-select"
          value={starterTemplateId}
          onChange={(e) => setStarterTemplateId(e.target.value)}
          className="h-9 rounded-md border border-default bg-canvas px-3 text-sm text-primary"
        >
          {STARTER_TEMPLATE_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="project-description-input" className="text-xs font-medium text-primary">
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
