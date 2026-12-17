import type { Project } from '@/domain/project/project';
import type { CodingRecordEntity, CodingRole, Stage4Payload } from '@/domain/coding/types';
import type { HumanMigrationPreviewResult } from '@/domain/coding/human-coding-migration';
import type { CodingWorkbenchData } from './types';

export async function fetchCodingProjects(): Promise<Project[]> {
  const projRes = await fetch('/api/projects');
  if (!projRes.ok) return [];
  const projData = (await projRes.json()) as { projects?: Project[] };
  return projData.projects ?? [];
}

export async function fetchCodingWorkbenchAndMigration(
  projectId: string,
  queryRecordId?: string | null,
): Promise<{
  workbench?: CodingWorkbenchData;
  migrationPreview?: HumanMigrationPreviewResult;
  error?: string;
}> {
  const codingUrl = queryRecordId
    ? `/api/projects/${projectId}/coding?recordId=${encodeURIComponent(queryRecordId)}`
    : `/api/projects/${projectId}/coding`;
  const [res, migRes] = await Promise.all([
    fetch(codingUrl),
    fetch(`/api/projects/${projectId}/coding/human-migration`),
  ]);
  if (!res.ok) {
    const errData = (await res.json().catch(() => ({}))) as { error?: string };
    return { error: errData.error ?? 'Failed to load coding workbench.' };
  }
  const workbench = (await res.json()) as CodingWorkbenchData;
  const migrationPreview = migRes.ok
    ? ((await migRes.json()) as HumanMigrationPreviewResult)
    : undefined;
  return { workbench, migrationPreview };
}

export async function saveCodingHumanReview(params: {
  projectId: string;
  recordId: string;
  payload: Stage4Payload;
  protocolVersionId?: string;
  importedFromJson?: { readonly sha256: string };
  rejectIncomplete?: boolean;
  codingRole?: CodingRole;
}): Promise<{ ok: boolean; data?: CodingRecordEntity; error?: string }> {
  const { projectId, recordId, payload, protocolVersionId, importedFromJson, rejectIncomplete, codingRole } = params;
  const res = await fetch(`/api/projects/${projectId}/coding`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'review',
      recordId,
      payload,
      reviewerId: 'researcher',
      protocolVersionId,
      ...(importedFromJson ? { importedFromJson } : {}),
      ...(rejectIncomplete ? { rejectIncomplete: true } : {}),
      ...(codingRole ? { codingRole } : {}),
    }),
  });
  const data = (await res.json().catch(() => ({}))) as CodingRecordEntity & { error?: string };
  if (!res.ok) return { ok: false, error: data.error ?? 'Failed to save human review.' };
  return { ok: true, data };
}

export async function submitCodebookAmendment(
  projectId: string,
  params: {
    fromProtocolVersion: string;
    toProtocolVersion: string;
    fieldId: string;
    fromCode: string;
    newCode: string;
    newLabel: string;
    rationale: string;
    matchOtherTexts?: readonly string[];
  },
): Promise<{ ok: boolean; affectedRecordsCount?: number; error?: string }> {
  const res = await fetch(`/api/projects/${projectId}/coding`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'amend', ...params }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    affectedRecordsCount?: number;
    affectedCount?: number;
    amendment?: { affectedRecordsCount?: number };
    error?: string;
  };
  if (!res.ok) return { ok: false, error: data.error ?? 'Failed to propose amendment.' };
  const affectedRecordsCount =
    data.affectedRecordsCount ?? data.affectedCount ?? data.amendment?.affectedRecordsCount ?? 0;
  return { ok: true, affectedRecordsCount };
}

export async function applyHumanCodingMigration(
  projectId: string,
  recordIds?: readonly string[],
): Promise<{ ok: boolean; updatedCount?: number; error?: string }> {
  const res = await fetch(`/api/projects/${projectId}/coding/human-migration`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'apply', recordIds }),
  });
  const data = (await res.json().catch(() => ({}))) as { updatedCount?: number; error?: string };
  if (!res.ok) return { ok: false, error: data.error ?? 'Failed to apply human coding mappings.' };
  return { ok: true, updatedCount: data.updatedCount };
}
