import type {
  ModelAvailabilityStatus,
  ModelPrice,
  ModelSpec,
} from '@/domain/screening/types';
import { err, ok, type Result } from '@/domain/shared/result';
import type { ScreeningUseCaseDeps } from './screening-dto';

export interface ModelWithStatusDto {
  readonly modelId: string;
  readonly name: string;
  readonly displayName: string | null;
  readonly description: string | null;
  readonly supportedGenerationMethods: readonly string[];
  readonly inputTokenLimit: number | null;
  readonly outputTokenLimit: number | null;
  readonly status: ModelAvailabilityStatus;
  readonly spec: ModelSpec | null;
  readonly prices: readonly ModelPrice[];
}

export interface RefreshModelsResult {
  readonly models: readonly ModelWithStatusDto[];
  readonly refreshedAt: string;
}

export async function refreshModelsFromApi(
  deps: ScreeningUseCaseDeps,
  fetchFn?: typeof fetch
): Promise<Result<RefreshModelsResult>> {
  if (!deps.llmProvider.listApiModels) {
    return err('VALIDATION_ERROR', 'Provider does not support listing API models.');
  }

  try {
    const apiModels = await deps.llmProvider.listApiModels(fetchFn);
    deps.screening.insertApiModelsSnapshot(apiModels);
    const refreshedAt = deps.clock.nowIso();

    const allSpecs = deps.screening.listModelSpecs();
    const allPrices = deps.screening.listModelPrices();

    const modelMap = new Map<string, ModelWithStatusDto>();

    for (const m of apiModels) {
      const spec = allSpecs.find((s) => s.modelId === m.modelId) ?? null;
      const prices = allPrices.filter((p) => p.modelId === m.modelId);
      const status = deps.screening.getModelAvailability(m.modelId);

      modelMap.set(m.modelId, {
        modelId: m.modelId,
        name: m.name,
        displayName: m.displayName,
        description: m.description,
        supportedGenerationMethods: m.supportedGenerationMethods,
        inputTokenLimit: m.inputTokenLimit,
        outputTokenLimit: m.outputTokenLimit,
        status,
        spec,
        prices,
      });
    }

    // Check for specs that are not in the API list (unlisted)
    for (const s of allSpecs) {
      if (!modelMap.has(s.modelId)) {
        const prices = allPrices.filter((p) => p.modelId === s.modelId);
        modelMap.set(s.modelId, {
          modelId: s.modelId,
          name: `models/${s.modelId}`,
          displayName: s.modelId,
          description: null,
          supportedGenerationMethods: [],
          inputTokenLimit: null,
          outputTokenLimit: null,
          status: 'UNLISTED',
          spec: s,
          prices,
        });
      }
    }

    const models = Array.from(modelMap.values());
    return ok({ models, refreshedAt });
  } catch (caughtErr: unknown) {
    const message = caughtErr instanceof Error ? caughtErr.message : String(caughtErr);
    return err('VALIDATION_ERROR', message);
  }
}
