import { computeModelDataSha256, findActivePrice } from '@/domain/screening/model-data';
import { resolveAssumedPdfTokensPerPage } from '@/domain/screening/prompt-and-cost';
import { getEffectiveModelOutputTokenLimit } from '@/domain/screening/stage-settings-types';
import type { RunThinkingLevel, ServiceTier } from '@/domain/screening/types';
import { sha256Hex } from '@/domain/shared/sha256';
import type { ScreeningUseCaseDeps } from './screening-dto';

export interface CanonicalRunConfirmationSettings {
  readonly projectId: string;
  readonly protocolVersionId: string;
  readonly stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3' | 'STAGE_4';
  readonly provider: string;
  readonly modelId: string;
  readonly thinkingLevel: RunThinkingLevel;
  readonly temperature: number | null;
  readonly serviceTier: string | null;
  readonly maxOutputTokens: number | null;
  readonly stream?: boolean | null;
  readonly modelDataSha256: string | null;
  readonly pdfTokensPerPage: number | null;
  readonly recordIds: ReadonlyArray<string>;
  readonly promptSha256: string;
  readonly schemaSha256: string;
  readonly estimatedCostUsd: number;
}

export function computeRunConfirmationHash(params: {
  readonly projectId: string;
  readonly protocolVersionId: string;
  readonly stage: string;
  readonly provider: string;
  readonly modelId: string;
  readonly thinkingLevel: string;
  readonly temperature?: number | null;
  readonly serviceTier?: string | null;
  readonly maxOutputTokens?: number | null;
  readonly stream?: boolean | null;
  readonly modelDataSha256?: string | null;
  readonly pdfTokensPerPage?: number | null;
  readonly recordIds: ReadonlyArray<string>;
  readonly promptSha256: string;
  readonly schemaSha256: string;
  readonly estimatedCostUsd: number;
}): string {
  if (params.provider === 'GEMINI') {
    const isMissing =
      params.temperature == null ||
      !params.serviceTier ||
      params.maxOutputTokens == null ||
      !params.modelDataSha256 ||
      params.pdfTokensPerPage == null;
    if (isMissing) {
      throw new Error('Missing required run parameters for confirmation hash computation.');
    }
  }
  const sortedRecordIdsHash = sha256Hex(
    [...params.recordIds].sort().join(',')
  );
  return sha256Hex(
    JSON.stringify({
      projectId: params.projectId,
      protocolVersionId: params.protocolVersionId,
      stage: params.stage,
      provider: params.provider,
      modelId: params.modelId,
      thinkingLevel: params.thinkingLevel,
      temperature: params.temperature ?? null,
      serviceTier: params.serviceTier ?? null,
      maxOutputTokens: params.maxOutputTokens ?? null,
      stream: params.stream ?? false,
      modelDataSha256: params.modelDataSha256 ?? null,
      pdfTokensPerPage: params.pdfTokensPerPage ?? null,
      recordIdsHash: sortedRecordIdsHash,
      promptSha256: params.promptSha256,
      schemaSha256: params.schemaSha256,
      estimatedCostUsd: Number(params.estimatedCostUsd.toFixed(6)),
    })
  );
}

export interface BuildCanonicalRunSettingsParams {
  readonly deps: Pick<ScreeningUseCaseDeps, 'screening'>;
  readonly projectId: string;
  readonly protocolVersionId: string;
  readonly stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3' | 'STAGE_4';
  readonly provider: string;
  readonly modelId: string;
  readonly thinkingLevel?: string | null;
  readonly temperature?: number | null;
  readonly serviceTier?: string | null;
  readonly maxOutputTokens?: number | null;
  readonly stream?: boolean | null;
  readonly spec?: ReturnType<ScreeningUseCaseDeps['screening']['findModelSpec']> | null;
  readonly activePrice?: ReturnType<typeof findActivePrice> | null;
  readonly recordIds: ReadonlyArray<string>;
  readonly promptSha256: string;
  readonly schemaSha256: string;
  readonly estimatedCostUsd: number;
  readonly assumedPdfTokensPerPage?: number | null;
}

export function buildCanonicalRunSettings(
  params: BuildCanonicalRunSettingsParams
): CanonicalRunConfirmationSettings {
  const thinkingLevel: RunThinkingLevel = (params.thinkingLevel ?? 'LOW') as RunThinkingLevel;
  const serviceTier: ServiceTier = (params.serviceTier ?? 'standard') as ServiceTier;
  const temperature = params.temperature ?? null;

  let maxOutputTokens = params.maxOutputTokens ?? 4096;
  const apiModelSnapshot = params.deps.screening.findLatestApiModel(params.modelId);
  const allowedLimit = apiModelSnapshot?.outputTokenLimit
    ? getEffectiveModelOutputTokenLimit(apiModelSnapshot.outputTokenLimit, params.spec, Boolean(params.stream))
    : null;
  if (allowedLimit && maxOutputTokens > allowedLimit) {
    maxOutputTokens = allowedLimit;
  }

  const modelDataSha256 =
    params.spec && params.activePrice
      ? computeModelDataSha256(params.spec, params.activePrice)
      : params.provider !== 'GEMINI'
      ? 'test-provider'
      : null;

  let pdfTokensPerPage = params.assumedPdfTokensPerPage ?? null;
  if (pdfTokensPerPage == null) {
    const pastUsage = params.deps.screening.getPastUsageStats(params.projectId, {
      stage: params.stage,
      modelId: params.modelId,
      serviceTier,
      thinkingLevel,
    });
    const stage2PastUsage =
      params.stage === 'STAGE_3' || params.stage === 'STAGE_4'
        ? params.deps.screening.getPastUsageStats(params.projectId, {
            stage: 'STAGE_2',
            modelId: params.modelId,
            serviceTier,
            thinkingLevel,
          })
        : null;
    pdfTokensPerPage = resolveAssumedPdfTokensPerPage({
      stage: params.stage,
      pastUsage,
      stage2PastUsage,
    });
  }

  return {
    projectId: params.projectId,
    protocolVersionId: params.protocolVersionId,
    stage: params.stage,
    provider: params.provider,
    modelId: params.modelId,
    thinkingLevel,
    temperature,
    serviceTier,
    maxOutputTokens,
    stream: params.stream ?? false,
    modelDataSha256,
    pdfTokensPerPage,
    recordIds: params.recordIds,
    promptSha256: params.promptSha256,
    schemaSha256: params.schemaSha256,
    estimatedCostUsd: params.estimatedCostUsd,
  };
}

interface ConfirmationTokenEntry {
  readonly createdAt: number;
  used: boolean;
}

const confirmationTokenRegistry = new Map<string, ConfirmationTokenEntry>();

export function registerRunConfirmationToken(
  hash: string,
  now: number = Date.now()
): void {
  confirmationTokenRegistry.set(hash, { createdAt: now, used: false });
}

export function consumeRunConfirmationToken(
  hash: string,
  now: number = Date.now(),
  ttlMs: number = 15 * 60 * 1000
): { readonly valid: boolean; readonly reason?: string } {
  const entry = confirmationTokenRegistry.get(hash);
  if (!entry) {
    return {
      valid: false,
      reason:
        'Cost confirmation token not recognized or expired. Please preview and re-confirm the run cost.',
    };
  }
  if (now - entry.createdAt > ttlMs) {
    return {
      valid: false,
      reason:
        'Cost confirmation token has expired (15-minute validity window exceeded). Please preview and re-confirm the run cost.',
    };
  }
  if (entry.used) {
    return {
      valid: false,
      reason:
        'Cost confirmation token has already been used. Please preview and confirm a new run.',
    };
  }
  entry.used = true;
  return { valid: true };
}

export function clearConfirmationTokensForTesting(): void {
  confirmationTokenRegistry.clear();
}
