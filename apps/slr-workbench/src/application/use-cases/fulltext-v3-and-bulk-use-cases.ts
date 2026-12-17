import path from 'node:path';
import fs from 'node:fs';
import { V3_EXTRACTOR_VERSION } from '@/domain/fulltext/pdf-layout-v3';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import type { FulltextUseCaseDeps } from './fulltext-dto';
import { reextractFileToV3, type ReextractV3PageItemsInput } from './fulltext-reextract-v3';
import { getResolvedPdfRoot } from './pdf-storage-config';

export async function reextractProjectToV3(
  deps: FulltextUseCaseDeps,
  projectId: string,
  options?: {
    readonly limit?: number;
    readonly extractPageItems?: (absPath: string) => Promise<readonly ReextractV3PageItemsInput[]>;
    readonly onProgress?: (done: number, total: number, summary: { upgradedCount: number; skippedCount: number; failedCount: number }) => void;
    readonly shouldCancel?: () => boolean;
  }
): Promise<Result<{ readonly upgradedCount: number; readonly skippedCount: number; readonly failedCount: number }>> {
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (${projectId}).`);
  const allFiles = deps.fulltexts.listFiles(projectId);
  const targets = typeof options?.limit === 'number' && options.limit > 0 ? allFiles.slice(0, options.limit) : allFiles;
  const summaries = deps.fulltexts.listFileTextSummaries(projectId);

  let upgradedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;

  for (let i = 0; i < targets.length; i++) {
    if (options?.shouldCancel?.()) break;
    const f = targets[i]!;
    const sum = summaries.get(f.id);
    if (sum && sum.extractorVersion >= V3_EXTRACTOR_VERSION) {
      skippedCount += 1;
      options?.onProgress?.(i + 1, targets.length, { upgradedCount, skippedCount, failedCount });
      continue;
    }

    const relNorm = f.relativePath.replace(/\\/g, '/');
    const absPath = path.isAbsolute(relNorm) ? relNorm : path.resolve(getResolvedPdfRoot(), relNorm);
    if (!fs.existsSync(absPath)) {
      failedCount += 1;
      options?.onProgress?.(i + 1, targets.length, { upgradedCount, skippedCount, failedCount });
      continue;
    }

    const res = await reextractFileToV3(
      {
        projects: deps.projects,
        fulltexts: deps.fulltexts,
        auditEvents: deps.auditEvents,
        clock: deps.clock,
        extractPdfPageItems: options?.extractPageItems
          ? () => options.extractPageItems!(absPath)
          : async () => {
              const { extractPdfPageItemsFromFile } = await import('@/infra/fulltext/pdf-v3-extractor');
              return extractPdfPageItemsFromFile(absPath);
            },
      },
      { projectId, fileId: f.id }
    );
    if (res.ok) upgradedCount += 1;
    else failedCount += 1;
    options?.onProgress?.(i + 1, targets.length, { upgradedCount, skippedCount, failedCount });
  }

  return ok({ upgradedCount, skippedCount, failedCount });
}

export function bulkConfirmOkFiles(
  deps: FulltextUseCaseDeps,
  projectId: string
): Result<{ readonly confirmedCount: number }> {
  if (!deps.projects.findById(projectId)) return err('NOT_FOUND', `Project not found (${projectId}).`);
  const files = deps.fulltexts.listFiles(projectId);
  const checks = deps.fulltexts.listFileChecks(projectId);
  const decisions = deps.fulltexts.listFileCheckDecisions(projectId);

  const latestCheckByFile = new Map<string, typeof checks[number]>();
  for (const c of checks) {
    const prev = latestCheckByFile.get(c.fileId);
    if (!prev || c.checkedAt.localeCompare(prev.checkedAt) > 0) latestCheckByFile.set(c.fileId, c);
  }
  const decidedFileIds = new Set(decisions.map((d) => d.fileId));

  let confirmedCount = 0;
  const nowMs = deps.clock.nowMs();
  const nowIso = deps.clock.nowIso();

  for (const f of files) {
    if (decidedFileIds.has(f.id)) continue;
    const latest = latestCheckByFile.get(f.id);
    if (latest?.status === 'OK') {
      deps.fulltexts.insertFileCheckDecision(projectId, {
        id: generateUlid(nowMs, deps.clock.randomBytes(10)),
        projectId,
        fileId: f.id,
        action: 'CONFIRM',
        note: 'Bulk confirmed automated OK check',
        actor: 'HUMAN',
        createdAt: nowIso,
      });
      confirmedCount += 1;
    }
  }

  if (confirmedCount > 0) {
    deps.auditEvents.insertProjectScoped(projectId, {
      id: generateUlid(nowMs, deps.clock.randomBytes(10)),
      eventType: 'FULLTEXT_BULK_CONFIRMED_OK',
      entityType: 'project',
      entityId: projectId,
      payloadJson: JSON.stringify({ confirmedCount }),
      createdAt: nowIso,
    });
  }

  return ok({ confirmedCount });
}
