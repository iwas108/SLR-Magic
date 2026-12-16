import crypto from 'node:crypto';
import { and, asc, desc, eq } from 'drizzle-orm';
import { generateUlid } from '@/domain/shared/ulid';
import { findActivePrice } from '@/domain/screening/model-data';
import type {
  ModelPrice,
  ModelSpec,
  PricingEntry,
} from '@/domain/screening/types';
import type { DrizzleDb } from '../db/connection';
import {
  modelPricesTable,
  modelSpecsTable,
} from '../db/schema';
import {
  mapModelPriceRow,
  mapModelSpecRow,
  mapPricingRowFromPrice,
} from './screening-mappers';

import {
  loadModelConfigJson,
  loadModelUpdatesJson,
} from './screening-models-config-loader';

export class ScreeningModelsRepository {
  constructor(private readonly db: DrizzleDb, options?: { readonly readOnly?: boolean }) {
    if (!options?.readOnly) this.seedDefaultModelDataIfEmpty();
  }

  private seedDefaultModelDataIfEmpty(): void {
    const config = loadModelConfigJson();
    if (!config) return;

    this.db.transaction(() => {
      for (const m of config.models) {
        if (!this.findModelSpec(m.modelId)) {
          this.insertModelSpecRow(
            {
              modelId: m.modelId,
              allowedThinkingLevels: m.allowedThinkingLevels,
              defaultThinkingLevel: m.defaultThinkingLevel,
              thinkingMode: 'levels',
              flexSupported: m.flexSupported,
              outputAllowanceTokens: m.outputAllowanceTokens,
              thinkingAllowanceByLevel: m.thinkingAllowanceByLevel,
              sourceUrl: m.sourceUrl,
              retrievedAt: m.retrievedAt,
            },
            1,
            true
          );
        }

        const existingPrices = this.findModelPrices(m.modelId);
        if (existingPrices.length === 0) {
          for (const p of m.prices) {
            this.upsertModelPrice({
              modelId: m.modelId,
              tier: p.tier,
              effectiveFrom: p.effectiveFrom,
              inputUsdPerMtok: p.inputUsdPerMtok,
              outputUsdPerMtok: p.outputUsdPerMtok,
              cachedInputUsdPerMtok: p.cachedInputUsdPerMtok,
              tier2ThresholdTokens: p.tier2ThresholdTokens,
              tier2InputUsdPerMtok: p.tier2InputUsdPerMtok,
              tier2OutputUsdPerMtok: p.tier2OutputUsdPerMtok,
              tier2CachedInputUsdPerMtok: p.tier2CachedInputUsdPerMtok,
              sourceUrl: m.sourceUrl,
              retrievedAt: m.retrievedAt,
            });
          }
        }
      }

      const updates = loadModelUpdatesJson();
      if (updates?.specUpdates) {
        for (const su of updates.specUpdates) {
          const base = this.findModelSpec(su.modelId, su.baseVersion);
          const target = this.findModelSpec(su.modelId, su.targetVersion);
          if (base && !target) {
            this.insertModelSpecRow(
              {
                modelId: su.modelId,
                allowedThinkingLevels: base.allowedThinkingLevels,
                defaultThinkingLevel: base.defaultThinkingLevel,
                thinkingMode: base.thinkingMode,
                flexSupported: su.flexSupported ?? base.flexSupported,
                outputAllowanceTokens: base.outputAllowanceTokens,
                streamingOutputTokenLimit: su.streamingOutputTokenLimit ?? base.streamingOutputTokenLimit ?? null,
                thinkingAllowanceByLevel: base.thinkingAllowanceByLevel,
                sourceUrl: su.sourceUrl,
                retrievedAt: su.retrievedAt,
                createdAt: su.createdAt,
              },
              su.targetVersion,
              true
            );
          }
        }
      }
      if (updates?.priceUpdates) {
        for (const pu of updates.priceUpdates) {
          this.db
            .update(modelPricesTable)
            .set({
              cachedInputUsdPerMtok: pu.cachedInputUsdPerMtok,
              sourceUrl: pu.sourceUrl,
              retrievedAt: pu.retrievedAt,
            })
            .where(
              and(
                eq(modelPricesTable.modelId, pu.modelId),
                eq(modelPricesTable.tier, pu.tier),
                eq(modelPricesTable.effectiveFrom, pu.effectiveFrom)
              )
            )
            .run();
        }
      }

      this.ensureBatchPricesFromStandard();
    }, { behavior: 'immediate' });
  }

  private ensureBatchPricesFromStandard(): void {
    const allPrices = this.db.select().from(modelPricesTable).all().map(mapModelPriceRow);
    const hasBatch = new Set(allPrices.filter((p) => p.tier === 'batch').map((p) => `${p.modelId}|${p.effectiveFrom}`));
    for (const p of allPrices) {
      if (p.tier !== 'standard' || hasBatch.has(`${p.modelId}|${p.effectiveFrom}`)) continue;
      this.upsertModelPrice({
        modelId: p.modelId, tier: 'batch', effectiveFrom: p.effectiveFrom,
        inputUsdPerMtok: p.inputUsdPerMtok * 0.5, outputUsdPerMtok: p.outputUsdPerMtok * 0.5,
        cachedInputUsdPerMtok: p.cachedInputUsdPerMtok !== null ? p.cachedInputUsdPerMtok * 0.5 : null,
        tier2ThresholdTokens: p.tier2ThresholdTokens,
        tier2InputUsdPerMtok: p.tier2InputUsdPerMtok !== null ? p.tier2InputUsdPerMtok * 0.5 : null,
        tier2OutputUsdPerMtok: p.tier2OutputUsdPerMtok !== null ? p.tier2OutputUsdPerMtok * 0.5 : null,
        tier2CachedInputUsdPerMtok: p.tier2CachedInputUsdPerMtok !== null ? p.tier2CachedInputUsdPerMtok * 0.5 : null,
        sourceUrl: p.sourceUrl, retrievedAt: p.retrievedAt,
      });
      hasBatch.add(`${p.modelId}|${p.effectiveFrom}`);
    }
  }

  findModelSpec(modelId: string, version?: number): ModelSpec | null {
    if (version !== undefined) {
      const row = this.db
        .select()
        .from(modelSpecsTable)
        .where(and(eq(modelSpecsTable.modelId, modelId), eq(modelSpecsTable.version, version)))
        .get();
      return row ? mapModelSpecRow(row) : null;
    }
    const row = this.db
      .select()
      .from(modelSpecsTable)
      .where(eq(modelSpecsTable.modelId, modelId))
      .orderBy(desc(modelSpecsTable.version))
      .limit(1)
      .get();
    return row ? mapModelSpecRow(row) : null;
  }

  findModelPrices(modelId: string): ModelPrice[] {
    const rows = this.db
      .select()
      .from(modelPricesTable)
      .where(eq(modelPricesTable.modelId, modelId))
      .orderBy(asc(modelPricesTable.effectiveFrom))
      .all();
    return rows.map(mapModelPriceRow);
  }

  listAllModelSpecs(): ModelSpec[] {
    const all = this.db
      .select()
      .from(modelSpecsTable)
      .orderBy(asc(modelSpecsTable.modelId), desc(modelSpecsTable.version))
      .all();
    const map = new Map<string, ModelSpec>();
    for (const r of all) {
      if (!map.has(r.modelId)) {
        map.set(r.modelId, mapModelSpecRow(r));
      }
    }
    return Array.from(map.values());
  }

  listModelSpecVersions(modelId: string): ModelSpec[] {
    const rows = this.db
      .select()
      .from(modelSpecsTable)
      .where(eq(modelSpecsTable.modelId, modelId))
      .orderBy(desc(modelSpecsTable.version))
      .all();
    return rows.map(mapModelSpecRow);
  }

  private insertModelSpecRow(spec: ModelSpec, version: number, ignoreConflict: boolean): ModelSpec {
    const id = generateUlid(Date.now(), crypto.randomBytes(10));
    const createdAt = spec.createdAt ?? new Date().toISOString();
    const query = this.db.insert(modelSpecsTable).values({
      id,
      modelId: spec.modelId,
      version,
      allowedThinkingLevelsJson: spec.allowedThinkingLevels ? JSON.stringify(spec.allowedThinkingLevels) : null,
      defaultThinkingLevel: spec.defaultThinkingLevel,
      thinkingMode: spec.thinkingMode ?? 'levels',
      flexSupported: spec.flexSupported,
      outputAllowanceTokens: spec.outputAllowanceTokens,
      streamingOutputTokenLimit: spec.streamingOutputTokenLimit ?? null,
      thinkingAllowanceByLevelJson: JSON.stringify(spec.thinkingAllowanceByLevel),
      sourceUrl: spec.sourceUrl,
      retrievedAt: spec.retrievedAt,
      createdAt,
    });
    (ignoreConflict
      ? query.onConflictDoNothing({ target: [modelSpecsTable.modelId, modelSpecsTable.version] })
      : query
    ).run();
    return { ...spec, id, version, createdAt };
  }

  upsertModelSpec(spec: ModelSpec): ModelSpec {
    const latest = this.findModelSpec(spec.modelId);
    return this.insertModelSpecRow(spec, (latest?.version ?? 0) + 1, false);
  }

  upsertModelPrice(price: ModelPrice): void {
    this.db
      .insert(modelPricesTable)
      .values({
        modelId: price.modelId,
        tier: price.tier,
        effectiveFrom: price.effectiveFrom,
        inputUsdPerMtok: price.inputUsdPerMtok,
        outputUsdPerMtok: price.outputUsdPerMtok,
        cachedInputUsdPerMtok: price.cachedInputUsdPerMtok,
        tier2ThresholdTokens: price.tier2ThresholdTokens,
        tier2InputUsdPerMtok: price.tier2InputUsdPerMtok,
        tier2OutputUsdPerMtok: price.tier2OutputUsdPerMtok,
        tier2CachedInputUsdPerMtok: price.tier2CachedInputUsdPerMtok,
        sourceUrl: price.sourceUrl,
        retrievedAt: price.retrievedAt,
      })
      .onConflictDoUpdate({
        target: [modelPricesTable.modelId, modelPricesTable.tier, modelPricesTable.effectiveFrom],
        set: {
          inputUsdPerMtok: price.inputUsdPerMtok,
          outputUsdPerMtok: price.outputUsdPerMtok,
          cachedInputUsdPerMtok: price.cachedInputUsdPerMtok,
          tier2ThresholdTokens: price.tier2ThresholdTokens,
          tier2InputUsdPerMtok: price.tier2InputUsdPerMtok,
          tier2OutputUsdPerMtok: price.tier2OutputUsdPerMtok,
          tier2CachedInputUsdPerMtok: price.tier2CachedInputUsdPerMtok,
          sourceUrl: price.sourceUrl,
          retrievedAt: price.retrievedAt,
        },
      })
      .run();
  }

  listPricing(): PricingEntry[] {
    const specs = this.listAllModelSpecs();
    const nowIso = new Date().toISOString();
    const result: PricingEntry[] = [];
    for (const spec of specs) {
      const prices = this.findModelPrices(spec.modelId);
      const active = findActivePrice(prices, spec.modelId, 'standard', nowIso);
      if (active) {
        result.push(mapPricingRowFromPrice(active));
      }
    }
    return result;
  }

  findPricingByModel(modelId: string): PricingEntry | null {
    const prices = this.findModelPrices(modelId);
    const active = findActivePrice(prices, modelId, 'standard', new Date().toISOString());
    return active ? mapPricingRowFromPrice(active) : null;
  }

  upsertPricing(entry: PricingEntry): void {
    this.upsertModelPrice({
      modelId: entry.modelId,
      tier: 'standard',
      effectiveFrom: entry.updatedAt,
      inputUsdPerMtok: entry.inputUsdPerMtok,
      outputUsdPerMtok: entry.outputUsdPerMtok,
      cachedInputUsdPerMtok: entry.cachedInputUsdPerMtok,
      tier2ThresholdTokens: null,
      tier2InputUsdPerMtok: null,
      tier2OutputUsdPerMtok: null,
      tier2CachedInputUsdPerMtok: null,
      sourceUrl: 'https://ai.google.dev/pricing',
      retrievedAt: entry.updatedAt,
    });
  }
}
