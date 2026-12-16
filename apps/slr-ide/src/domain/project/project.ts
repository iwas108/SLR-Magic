import type { PdfishConfig } from '@slr-magic/contracts';
import { isValidUlid } from '../shared/ulid';
import {
  DEFAULT_PDFISH_CONFIG,
  validateDomainContext,
  validateHostingMode,
  type ProjectHostingMode,
} from './project-isolation';

export interface Project {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly domainContext?: string;
  readonly pdfishConfig?: PdfishConfig;
  readonly hostingMode?: ProjectHostingMode;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export type ValidationResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: string };

const MAX_NAME_LENGTH = 120;
const MAX_DESCRIPTION_LENGTH = 1000;

export function validateProjectName(rawName: string): ValidationResult<string> {
  const trimmed = rawName.trim();
  if (trimmed.length === 0) {
    return { ok: false, error: 'Project name is required.' };
  }
  if (trimmed.length > MAX_NAME_LENGTH) {
    return {
      ok: false,
      error: `Project name must be at most ${MAX_NAME_LENGTH} characters.`,
    };
  }
  return { ok: true, value: trimmed };
}

export function validateProjectDescription(
  rawDescription: string
): ValidationResult<string> {
  const trimmed = rawDescription.trim();
  if (trimmed.length > MAX_DESCRIPTION_LENGTH) {
    return {
      ok: false,
      error: `Project description must be at most ${MAX_DESCRIPTION_LENGTH} characters.`,
    };
  }
  return { ok: true, value: trimmed };
}

export function createProjectEntity(params: {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly domainContext?: string;
  readonly pdfishConfig?: PdfishConfig;
  readonly hostingMode?: ProjectHostingMode;
  readonly nowIso: string;
}): ValidationResult<Project> {
  if (!isValidUlid(params.id)) {
    return { ok: false, error: 'Project ID must be a valid ULID.' };
  }
  const nameCheck = validateProjectName(params.name);
  if (!nameCheck.ok) {
    return nameCheck;
  }
  const descCheck = validateProjectDescription(params.description ?? '');
  if (!descCheck.ok) {
    return descCheck;
  }
  const domainCheck = validateDomainContext(params.domainContext);
  if (!domainCheck.ok) {
    return domainCheck;
  }
  const hostingCheck = validateHostingMode(params.hostingMode);
  if (!hostingCheck.ok) {
    return hostingCheck;
  }
  return {
    ok: true,
    value: {
      id: params.id,
      name: nameCheck.value,
      description: descCheck.value,
      domainContext: domainCheck.value,
      pdfishConfig: params.pdfishConfig ?? DEFAULT_PDFISH_CONFIG,
      hostingMode: hostingCheck.value,
      createdAt: params.nowIso,
      updatedAt: params.nowIso,
    },
  };
}

export function renameProjectEntity(
  project: Project,
  params: {
    readonly name: string;
    readonly description?: string;
    readonly domainContext?: string;
    readonly pdfishConfig?: PdfishConfig;
    readonly hostingMode?: ProjectHostingMode;
    readonly nowIso: string;
  }
): ValidationResult<Project> {
  const nameCheck = validateProjectName(params.name);
  if (!nameCheck.ok) {
    return nameCheck;
  }
  const descSource =
    params.description !== undefined ? params.description : project.description;
  const descCheck = validateProjectDescription(descSource);
  if (!descCheck.ok) {
    return descCheck;
  }
  const domainCheck = validateDomainContext(
    params.domainContext !== undefined
      ? params.domainContext
      : (project.domainContext ?? 'general')
  );
  if (!domainCheck.ok) {
    return domainCheck;
  }
  const hostingCheck = validateHostingMode(
    params.hostingMode !== undefined
      ? params.hostingMode
      : (project.hostingMode ?? 'loopback')
  );
  if (!hostingCheck.ok) {
    return hostingCheck;
  }
  return {
    ok: true,
    value: {
      ...project,
      name: nameCheck.value,
      description: descCheck.value,
      domainContext: domainCheck.value,
      pdfishConfig:
        params.pdfishConfig ?? project.pdfishConfig ?? DEFAULT_PDFISH_CONFIG,
      hostingMode: hostingCheck.value,
      updatedAt: params.nowIso,
    },
  };
}
