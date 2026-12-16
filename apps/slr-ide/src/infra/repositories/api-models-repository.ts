import crypto from 'node:crypto';
import { desc, eq } from 'drizzle-orm';
import type { ApiModelSnapshot, ModelAvailabilityStatus } from '@/domain/screening/types';
import type { ApiModelSummary } from '@/application/ports';
import { generateUlid } from '@/domain/shared/ulid';
import type { DrizzleDb } from '../db/connection';
import { apiModelsTable } from '../db/schema';
import type { ScreeningModelsRepository } from './screening-models-repository';

export function mapApiModelRow(
  row: typeof apiModelsTable.$inferSelect
): ApiModelSnapshot {
  return {
    id: row.id,
    modelId: row.modelId,
    name: row.name,
    displayName: row.displayName ?? null,
    description: row.description ?? null,
    supportedGenerationMethods: JSON.parse(row.supportedGenerationMethodsJson) as readonly string[],
    inputTokenLimit: row.inputTokenLimit ?? null,
    outputTokenLimit: row.outputTokenLimit ?? null,
    thinking: row.thinking !== null && row.thinking !== undefined ? Boolean(row.thinking) : null,
    baseModelId: row.baseModelId ?? null,
    version: row.version ?? null,
    temperature: row.temperature ?? null,
    maxTemperature: row.maxTemperature ?? null,
    topP: row.topP ?? null,
    topK: row.topK ?? null,
    retrievedAt: row.retrievedAt,
  };
}

export class ApiModelsRepository {
  constructor(private readonly db: DrizzleDb) {}

  insertSnapshot(models: readonly ApiModelSummary[], retrievedAt: string): void {
    for (const m of models) {
      const id = generateUlid(Date.now(), crypto.randomBytes(10));
      this.db
        .insert(apiModelsTable)
        .values({
          id,
          modelId: m.modelId,
          name: m.name,
          displayName: m.displayName ?? null,
          description: m.description ?? null,
          supportedGenerationMethodsJson: JSON.stringify(m.supportedGenerationMethods),
          inputTokenLimit: m.inputTokenLimit ?? null,
          outputTokenLimit: m.outputTokenLimit ?? null,
          thinking: typeof m.thinking === 'boolean' ? m.thinking : null,
          baseModelId: m.baseModelId ?? null,
          version: m.version ?? null,
          temperature: m.temperature ?? null,
          maxTemperature: m.maxTemperature ?? null,
          topP: m.topP ?? null,
          topK: m.topK ?? null,
          retrievedAt,
        })
        .run();
    }
  }

  listLatest(): ApiModelSnapshot[] {
    const latestRow = this.db
      .select({ retrievedAt: apiModelsTable.retrievedAt })
      .from(apiModelsTable)
      .orderBy(desc(apiModelsTable.retrievedAt))
      .limit(1)
      .get();

    if (!latestRow) return [];

    const rows = this.db
      .select()
      .from(apiModelsTable)
      .where(eq(apiModelsTable.retrievedAt, latestRow.retrievedAt))
      .all();

    return rows.map(mapApiModelRow);
  }

  findLatestByModel(modelId: string): ApiModelSnapshot | null {
    const latestList = this.listLatest();
    return latestList.find((m) => m.modelId === modelId) ?? null;
  }

  getModelAvailability(
    modelsRepo: ScreeningModelsRepository,
    modelId: string
  ): ModelAvailabilityStatus {
    const latestApiModels = this.listLatest();
    if (latestApiModels.length > 0) {
      const isListed = latestApiModels.some((m) => m.modelId === modelId);
      if (!isListed) {
        return 'UNLISTED';
      }
    }

    const spec = modelsRepo.findModelSpec(modelId);
    if (!spec) {
      return 'NEEDS_DATA';
    }

    if (spec.thinkingMode === 'levels') {
      if (!spec.allowedThinkingLevels || spec.allowedThinkingLevels.length === 0) {
        return 'NEEDS_DATA';
      }
    }

    const prices = modelsRepo.findModelPrices(modelId);
    if (prices.length === 0) {
      return 'NEEDS_DATA';
    }

    return 'READY';
  }
}
