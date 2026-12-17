import crypto from 'node:crypto';
import { gzipSync } from 'node:zlib';
import type { ExplorerBundleLoaderPort } from '@/application/ports/visual-ports';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import {
  assembleExplorerHtml,
  assertExplorerHtmlSecurity,
  assertExplorerJsonSecurity,
} from '@/domain/reporting/explorer-html';
import type { WorkbenchArchiveVariant } from '@/domain/reporting/workbench-archive-types';
import { err, ok, type Result } from '@/domain/shared/result';
import { resolveStage4BlindLockState } from './independent-core-blindness';
import { resolveOsUsername, resolveResearcherEmail } from './replication-bundle-helpers';
import {
  getCachedReviewExplorerExport,
  setCachedReviewExplorerExport,
} from './review-explorer-cache';
import type { TwinAnatomyUseCaseDeps } from './twin-anatomy-use-case';
import {
  buildWorkbenchArchiveDb,
  type WorkbenchArchiveBuilderDeps,
} from './workbench-archive-builder';

export type ReviewExplorerUseCaseDeps = TwinAnatomyUseCaseDeps & {
  readonly explorerBundleLoader: ExplorerBundleLoaderPort;
};

export interface ReviewExplorerExportResult {
  readonly html: string;
  readonly fileName: string;
  readonly byteLength: number;
  readonly exceeds50Mb: boolean;
  readonly dataBlockSha256: string;
  readonly withheldRecordCount: number;
  readonly studyCount: number;
  readonly recordCount: number;
}

export interface ReviewExplorerMetaResult {
  readonly available: true;
  readonly fileName: string;
  readonly byteLength: number;
  readonly exceeds50Mb: boolean;
  readonly dataBlockSha256: string;
  readonly withheldRecordCount: number;
  readonly studyCount: number;
  readonly recordCount: number;
}

const FIFTY_MB_BYTES = 50 * 1024 * 1024;

function slugifyProject(name: string, id: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || id;
}

export function estimateReviewExplorerMeta(
  deps: ReviewExplorerUseCaseDeps,
  projectId: string,
  options?: {
    readonly variant?: WorkbenchArchiveVariant;
    readonly template?: string;
    readonly protocolVersionId?: string;
    readonly includeHumanNotes?: boolean;
  }
): Result<ReviewExplorerMetaResult> {
  const project = deps.projects.findById(projectId);
  if (!project) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);

  const variant: WorkbenchArchiveVariant = options?.variant === 'light' ? 'light' : 'full';
  const includeHumanNotes = options?.includeHumanNotes !== false;
  const activeProtocol = selectActiveProtocolVersion(
    deps.protocols.listByProject(projectId),
    options?.protocolVersionId
  );
  const bundleAssets = deps.explorerBundleLoader.loadBundleAssets();
  const marker = deps.reporting.getExportCountsCacheMarker?.(projectId) ?? null;
  const cacheKey = marker
    ? `${projectId}::${activeProtocol?.id ?? 'default'}::${activeProtocol?.contentSha256 ?? 'none'}::${variant}::${includeHumanNotes ? '1' : '0'}::${options?.template ?? 'default'}::${bundleAssets.appCommitHash}::${marker}`
    : null;
  if (cacheKey) {
    const cached = getCachedReviewExplorerExport(cacheKey);
    if (cached) {
      return ok({ available: true, ...cached });
    }
  }

  const blindLockState = resolveStage4BlindLockState(deps, projectId);
  const recordCount = deps.identification.countRecords
    ? deps.identification.countRecords(projectId)
    : deps.identification.listRecords(projectId).length;
  const studyCount = deps.coding.countCurrentCodedRecords
    ? deps.coding.countCurrentCodedRecords(projectId)
    : deps.coding.listAllCurrent(projectId).length;
  const baseAssetBytes =
    bundleAssets.baseAssetBytes ??
    Buffer.byteLength(bundleAssets.shellHtml, 'utf8') +
      Buffer.byteLength(bundleAssets.inlineCss, 'utf8') +
      Buffer.byteLength(bundleAssets.inlineJs, 'utf8');
  const perRecordEstimate = variant === 'full' ? 750 : 250;
  const byteLength = baseAssetBytes + recordCount * perRecordEstimate + studyCount * 1800;
  const slug = slugifyProject(project.name, project.id);

  return ok({
    available: true,
    fileName: `${slug}-slr-workbench-${variant}.html`,
    byteLength,
    exceeds50Mb: byteLength > FIFTY_MB_BYTES,
    dataBlockSha256: 'computed-on-export',
    withheldRecordCount: blindLockState.lockedRecordIds.size,
    studyCount,
    recordCount,
  });
}

export async function buildReviewExplorerExport(
  deps: WorkbenchArchiveBuilderDeps,
  projectId: string,
  options?: {
    readonly variant?: WorkbenchArchiveVariant;
    readonly template?: string;
    readonly protocolVersionId?: string;
    readonly includeHumanNotes?: boolean;
  }
): Promise<Result<ReviewExplorerExportResult>> {
  const project = deps.projects.findById(projectId);
  if (!project) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);

  const variant: WorkbenchArchiveVariant = options?.variant === 'light' ? 'light' : 'full';
  const includeHumanNotes = options?.includeHumanNotes !== false;
  const pvId = options?.protocolVersionId;
  const activeProtocol = selectActiveProtocolVersion(deps.protocols.listByProject(projectId), pvId);
  const bundleAssets = deps.explorerBundleLoader.loadBundleAssets();

  const marker = deps.reporting.getExportCountsCacheMarker?.(projectId) ?? null;
  const cacheKey = marker
    ? `${projectId}::${activeProtocol?.id ?? 'default'}::${activeProtocol?.contentSha256 ?? 'none'}::${variant}::${includeHumanNotes ? '1' : '0'}::${options?.template ?? 'default'}::${bundleAssets.appCommitHash}::${marker}`
    : null;
  if (cacheKey) {
    const cached = getCachedReviewExplorerExport(cacheKey);
    if (cached) return ok(cached);
  }

  const archiveRes = buildWorkbenchArchiveDb(deps, projectId, {
    variant,
    includeHumanNotes,
    protocolVersionId: pvId,
    template: options?.template,
    appCommitHash: bundleAssets.appCommitHash,
  });
  if (!archiveRes.ok) return archiveRes;

  const baseJson = JSON.stringify(archiveRes.value);
  const dataBlockSha256 = crypto.createHash('sha256').update(baseJson, 'utf8').digest('hex');
  const shaNeedle = '"dataBlockSha256":""';
  const archiveJson = baseJson.includes(shaNeedle)
    ? baseJson.replace(shaNeedle, `"dataBlockSha256":"${dataBlockSha256}"`)
    : JSON.stringify({
        ...archiveRes.value,
        meta: { ...archiveRes.value.meta, dataBlockSha256 },
      });

  const secOpts = {
    researcherEmail: resolveResearcherEmail(deps),
    osUsername: resolveOsUsername(),
  };
  assertExplorerJsonSecurity(archiveJson, secOpts);

  const compressedBase64 = gzipSync(Buffer.from(archiveJson, 'utf8'), { level: 3 }).toString('base64');

  const html = assembleExplorerHtml({
    title: `${project.name} — SLR Workbench (${variant})`,
    shellHtml: bundleAssets.shellHtml,
    inlineCss: bundleAssets.inlineCss,
    inlineJs: bundleAssets.inlineJs,
    payloadJson: compressedBase64,
  });

  assertExplorerHtmlSecurity(html, { ...secOpts, payloadAlreadyVerified: true });

  const byteLength = Buffer.byteLength(html, 'utf8');
  const slug = slugifyProject(project.name, project.id);
  const result: ReviewExplorerExportResult = {
    html,
    fileName: `${slug}-slr-workbench-${variant}.html`,
    byteLength,
    exceeds50Mb: byteLength > FIFTY_MB_BYTES,
    dataBlockSha256,
    withheldRecordCount: archiveRes.value.meta.withheldRecordCount,
    studyCount: archiveRes.value.meta.studyCount,
    recordCount: archiveRes.value.meta.recordCount,
  };
  if (cacheKey) {
    setCachedReviewExplorerExport(cacheKey, result);
  }
  return ok(result);
}
