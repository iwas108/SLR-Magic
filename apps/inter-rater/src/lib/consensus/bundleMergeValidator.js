import { SlrReviewBundleV2Schema } from '@slr-magic/contracts';
import { computeReviewBundleSha256 } from '../sha256.js';

/**
 * Validates and verifies SHA-256 of 2+ reviewer `.slr-review` v2.0 bundles for consensus merge.
 */
export function validateReviewerBundlesForMerge(rawBundles) {
  if (!Array.isArray(rawBundles) || rawBundles.length < 2) {
    throw new Error('Track A consensus merge requires at least 2 reviewer .slr-review v2.0 files.');
  }

  const validated = [];
  const reviewerIds = new Set();
  let expectedProjectId = null;
  let expectedProtocolId = null;
  let expectedStage = null;

  for (let i = 0; i < rawBundles.length; i += 1) {
    const parsed = SlrReviewBundleV2Schema.safeParse(rawBundles[i]);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new Error(`Bundle #${i + 1} is invalid: ${issue?.message ?? parsed.error.message}`);
    }
    const bundle = parsed.data;
    if (bundle.bundleSha256) {
      const actualSha = computeReviewBundleSha256(bundle);
      if (actualSha !== bundle.bundleSha256) {
        throw new Error(
          `SHA-256 verification failed for reviewer "${bundle.reviewerSlotId}".`
        );
      }
    }

    if (expectedProjectId === null) {
      expectedProjectId = bundle.projectId;
      expectedProtocolId = bundle.protocol.id;
      expectedStage = bundle.stage;
    } else {
      if (bundle.projectId !== expectedProjectId) {
        throw new Error(
          `Project mismatch: reviewer "${bundle.reviewerSlotId}" belongs to project "${bundle.projectId}", expected "${expectedProjectId}".`
        );
      }
      if (bundle.protocol.id !== expectedProtocolId) {
        throw new Error(
          `Protocol mismatch: reviewer "${bundle.reviewerSlotId}" uses protocol "${bundle.protocol.id}", expected "${expectedProtocolId}".`
        );
      }
      if (bundle.stage !== expectedStage) {
        throw new Error(
          `Stage mismatch: reviewer "${bundle.reviewerSlotId}" is Stage ${bundle.stage}, expected Stage ${expectedStage}.`
        );
      }
    }

    if (reviewerIds.has(bundle.reviewerSlotId)) {
      throw new Error(`Duplicate reviewerSlotId "${bundle.reviewerSlotId}". Each file must come from a distinct reviewer.`);
    }
    reviewerIds.add(bundle.reviewerSlotId);
    validated.push(bundle);
  }

  return validated;
}

function stableStringifyField(val) {
  if (val === undefined || val === null) return '';
  if (Array.isArray(val)) {
    const normalized = val.map((v) => String(v).trim()).sort();
    return JSON.stringify(normalized);
  }
  if (typeof val === 'object') return JSON.stringify(val);
  return String(val).trim();
}

export function detectFieldDiscrepancies(stage, protocol, entries) {
  const discrepancies = [];
  const decided = entries.filter((e) => e.decision);
  if (decided.length < 2) return discrepancies;

  if (stage === 3) {
    const qaCodes = new Set();
    for (const e of decided) {
      Object.keys(e.quality || {}).forEach((k) => {
        if (!k.startsWith('_')) qaCodes.add(k);
      });
    }
    for (const code of qaCodes) {
      const vals = decided
        .map((e) => Number(e.quality?.[code]?.value ?? e.quality?.[code]))
        .filter((v) => Number.isFinite(v));
      if (vals.length >= 2 && Math.max(...vals) - Math.min(...vals) > 0.5) {
        discrepancies.push(`QA ${code} score spread (${Math.min(...vals)} vs ${Math.max(...vals)})`);
      }
    }
  }

  if (stage === 4) {
    for (const field of protocol.codebook?.fields || []) {
      const serialized = decided.map((e) => stableStringifyField(e.extracted?.[field.key]));
      if (new Set(serialized).size > 1) {
        discrepancies.push(`Codebook "${field.label}" mismatch`);
      }
    }
  }

  return discrepancies;
}
