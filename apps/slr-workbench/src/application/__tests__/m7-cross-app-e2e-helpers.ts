import { expect } from 'vitest';
import type { CodebookDefinition } from '@slr-magic/contracts';
import { computeReviewBundleSha256 } from '@/domain/hitl/hitl-governance';
import {
  computeTrackAInterRaterAgreement,
  exportBlindedReviewBundleV2,
  importSignedTrackAConsensus,
} from '../use-cases/hitl-track-a-use-cases';

type TrackADeps = Parameters<typeof exportBlindedReviewBundleV2>[0] &
  Parameters<typeof computeTrackAInterRaterAgreement>[0] &
  Parameters<typeof importSignedTrackAConsensus>[0];

export function stage4AppraiseFixture(isFirst: boolean): Record<string, unknown> {
  return {
    Human_Decision: 'Include',
    Human_Rationale: isFirst
      ? 'Verified carbon tax steel study'
      : 'Verified cap-and-trade power/transport study',
    Extracted: isFirst
      ? {
          policy_instrument: 'Carbon Tax',
          sectors: ['Industry', 'Power'],
          sample_years: { value: 8, unit: 'years' },
          quasi_experimental: true,
          jurisdiction: 'Germany',
          key_finding: 'Industrial emissions declined by 14% after carbon tax introduction.',
        }
      : {
          policy_instrument: 'Cap-and-Trade',
          sectors: ['Power', 'Transport'],
          sample_years: { value: 6, unit: 'years' },
          quasi_experimental: true,
          jurisdiction: 'California',
          key_finding: 'Power sector emissions dropped 11% under cap-and-trade.',
        },
    Verified_Quotes: [
      {
        fieldKey: 'key_finding',
        pageNumber: isFirst ? 3 : 5,
        quoteText: isFirst
          ? 'Industrial emissions fell 14% relative to synthetic control industries.'
          : 'Covered power plants reduced CO2 output by 11% over six compliance years.',
        verified: true,
      },
    ],
  };
}

export const M7_FULL_CODEBOOK: CodebookDefinition = {
  version: '2.0.0',
  fields: [
    {
      key: 'policy_instrument',
      label: 'Policy Instrument',
      description: 'Primary climate policy mechanism',
      type: 'enum',
      required: true,
      enumValues: ['Carbon Tax', 'Cap-and-Trade', 'Subsidy'],
      requireQuoteGrounding: false,
    },
    {
      key: 'sectors',
      label: 'Target Sectors',
      description: 'Economic sectors covered',
      type: 'multi_enum',
      required: true,
      enumValues: ['Power', 'Transport', 'Industry'],
      requireQuoteGrounding: false,
    },
    {
      key: 'sample_years',
      label: 'Study Horizon',
      description: 'Observation duration in years',
      type: 'number_with_unit',
      required: true,
      unit: 'years',
      requireQuoteGrounding: false,
    },
    {
      key: 'quasi_experimental',
      label: 'Quasi-Experimental',
      description: 'Uses causal identification strategy',
      type: 'boolean',
      required: true,
      requireQuoteGrounding: false,
    },
    {
      key: 'jurisdiction',
      label: 'Jurisdiction',
      description: 'Country or region',
      type: 'string',
      required: true,
      requireQuoteGrounding: false,
    },
    {
      key: 'key_finding',
      label: 'Key Finding',
      description: 'Quote-anchored primary empirical result',
      type: 'quote_anchored_text',
      required: true,
      requireQuoteGrounding: true,
    },
  ],
};

export async function loadInterRaterModules() {
  const load = <T>(relPath: string): Promise<T> =>
    import(/* @vite-ignore */ relPath) as Promise<T>;
  const slrReviewV2 = await load<Record<string, (...args: unknown[]) => unknown>>(
    '../../../../inter-rater/src/lib/slrReviewV2.js',
  );
  const consensusV2 = await load<Record<string, (...args: unknown[]) => unknown>>(
    '../../../../inter-rater/src/lib/consensusV2.js',
  );
  const sha256Mod = await load<Record<string, (...args: unknown[]) => unknown>>(
    '../../../../inter-rater/src/lib/sha256.js',
  );
  const storageMod = await load<{
    InMemorySessionStore: new () => {
      createSession: (name: string, papers: unknown[], metadata: unknown) => Promise<{ id: string }>;
      updatePaperAppraisal: (sessionId: string, paperId: string, patch: unknown) => Promise<void>;
      getSession: (sessionId: string) => Promise<unknown>;
      getPapersForSession: (sessionId: string) => Promise<unknown[]>;
    };
  }>('../../../../inter-rater/src/StorageService.js');

  return { slrReviewV2, consensusV2, sha256Mod, storageMod };
}

export async function runTrackAStageRoundTrip(
  container: TrackADeps,
  mods: Awaited<ReturnType<typeof loadInterRaterModules>>,
  input: {
    readonly projectId: string;
    readonly protocolVersionId: string;
    readonly stage: number;
    readonly paperIds: string[];
    readonly appraiseFn: (reviewerSlot: string, paperId: string) => Record<string, unknown>;
    readonly resolutions: Record<string, unknown>;
  },
): Promise<void> {
  const bA = exportBlindedReviewBundleV2(container, {
    projectId: input.projectId,
    protocolVersionId: input.protocolVersionId,
    stage: input.stage,
    reviewerSlotId: 'rev-alice',
    paperIds: input.paperIds,
  });
  const bB = exportBlindedReviewBundleV2(container, {
    projectId: input.projectId,
    protocolVersionId: input.protocolVersionId,
    stage: input.stage,
    reviewerSlotId: 'rev-bob',
    paperIds: input.paperIds,
  });
  if (!bA.ok || !bB.ok) throw new Error(`Blinded export failed for stage ${input.stage}`);

  // Verify exact SHA-256 parity between IDE Node crypto and Inter-Rater pure-JS SHA-256
  expect(mods.sha256Mod.computeReviewBundleSha256!(bA.value)).toBe(bA.value.bundleSha256);
  expect(computeReviewBundleSha256(bA.value as unknown as Record<string, unknown>)).toBe(
    bA.value.bundleSha256,
  );

  const exportedBundles: unknown[] = [];
  for (const rawBundle of [bA.value, bB.value]) {
    const parsed = (await mods.slrReviewV2.parseSlrReviewV2Bundle!(rawBundle)) as {
      papers: Array<{ Paper_ID: string }>;
      metadata: { reviewerSlotId: string };
    };
    const store = new mods.storageMod.InMemorySessionStore();
    const sessionRef = await store.createSession(
      `stage${input.stage}-${parsed.metadata.reviewerSlotId}.slr-review`,
      parsed.papers,
      parsed.metadata,
    );
    for (const p of parsed.papers) {
      await store.updatePaperAppraisal(
        sessionRef.id,
        p.Paper_ID,
        input.appraiseFn(parsed.metadata.reviewerSlotId, p.Paper_ID),
      );
    }
    const session = await store.getSession(sessionRef.id);
    const sessionPapers = await store.getPapersForSession(sessionRef.id);
    const exportedJson = (await mods.slrReviewV2.exportSlrReviewV2Bundle!(
      session,
      sessionPapers,
      parsed.metadata.reviewerSlotId,
    )) as string;
    exportedBundles.push(JSON.parse(exportedJson));
  }

  const validated = mods.consensusV2.validateReviewerBundlesForMerge!(exportedBundles);
  const workspace = mods.consensusV2.buildConsensusWorkspace!(validated) as {
    percentAgreement: number;
    cohensKappa: number | null;
    fleissKappa: number | null;
    krippendorffAlpha: number | null;
  };

  const ideIrr = computeTrackAInterRaterAgreement(container, {
    projectId: input.projectId,
    protocolVersionId: input.protocolVersionId,
    stage: input.stage,
    reviewerBundles: exportedBundles,
  });
  expect(ideIrr.ok).toBe(true);
  if (ideIrr.ok) {
    expect(ideIrr.value.percentAgreement).toBe(workspace.percentAgreement);
    expect(ideIrr.value.cohensKappa).toBe(workspace.cohensKappa);
    expect(ideIrr.value.fleissKappa).toBe(workspace.fleissKappa);
    expect(ideIrr.value.krippendorffAlpha).toBe(workspace.krippendorffAlpha);
  }

  const signed = mods.consensusV2.buildSignedConsensusBundleV2!({
    workspace,
    resolutions: input.resolutions,
    chairReviewerId: 'chair-lead',
  }) as { bundle: unknown };

  const imported = importSignedTrackAConsensus(container, {
    projectId: input.projectId,
    bundle: signed.bundle,
    cohortPaperIds: input.paperIds,
  });
  expect(imported.ok).toBe(true);
}
