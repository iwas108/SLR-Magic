import fs from 'node:fs';
import path from 'node:path';
import { getIdeRoot } from '../paths/workspace-paths';

export interface RawModelConfigJson {
  sourceUrl: string;
  retrievedAt: string;
  models: Array<{
    modelId: string;
    allowedThinkingLevels: Array<'minimal' | 'low' | 'medium' | 'high'> | null;
    defaultThinkingLevel: ('minimal' | 'low' | 'medium' | 'high') | null;
    flexSupported: 'yes' | 'no' | 'unknown';
    outputAllowanceTokens: number;
    thinkingAllowanceByLevel: Record<string, number>;
    sourceUrl: string;
    retrievedAt: string;
    prices: Array<{
      tier: 'standard' | 'flex' | 'batch';
      effectiveFrom: string;
      inputUsdPerMtok: number;
      outputUsdPerMtok: number;
      cachedInputUsdPerMtok: number | null;
      tier2ThresholdTokens: number | null;
      tier2InputUsdPerMtok: number | null;
      tier2OutputUsdPerMtok: number | null;
      tier2CachedInputUsdPerMtok: number | null;
    }>;
  }>;
}

export interface RawModelUpdatesJson {
  specUpdates?: Array<{
    modelId: string;
    targetVersion: number;
    baseVersion: number;
    flexSupported?: 'yes' | 'no' | 'unknown';
    streamingOutputTokenLimit?: number;
    sourceUrl: string;
    retrievedAt: string;
    createdAt: string;
  }>;
  priceUpdates?: Array<{
    modelId: string;
    tier: string;
    effectiveFrom: string;
    cachedInputUsdPerMtok: number;
    sourceUrl: string;
    retrievedAt: string;
  }>;
}

export function loadModelUpdatesJson(): RawModelUpdatesJson | null {
  const ideRoot = getIdeRoot();
  const possiblePaths = [
    path.join(ideRoot, 'config', 'gemini-models-updates.json'),
    path.join(process.cwd(), 'app', 'config', 'gemini-models-updates.json'),
    path.join(process.cwd(), 'config', 'gemini-models-updates.json'),
  ];
  for (const p of possiblePaths) {
    if (fs.existsSync(p)) {
      try {
        return JSON.parse(fs.readFileSync(p, 'utf-8')) as RawModelUpdatesJson;
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function loadModelConfigJson(): RawModelConfigJson | null {
  const ideRoot = getIdeRoot();
  const possiblePaths = [
    path.join(ideRoot, 'config', 'gemini-models-2026-10-21.json'),
    path.join(process.cwd(), 'app', 'config', 'gemini-models-2026-10-21.json'),
    path.join(process.cwd(), 'config', 'gemini-models-2026-10-21.json'),
  ];
  for (const p of possiblePaths) {
    if (fs.existsSync(p)) {
      try {
        return JSON.parse(fs.readFileSync(p, 'utf-8')) as RawModelConfigJson;
      } catch {
        return null;
      }
    }
  }
  return null;
}
