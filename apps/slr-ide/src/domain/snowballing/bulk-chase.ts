import { err, ok, type Result } from '@/domain/shared/result';
import type {
  SnowballAvailableBatchDto,
  SnowballBulkChaseRef,
  SnowballDirection,
} from './types';

export function suggestDirectionForBatch(input: {
  readonly searchArm: string;
  readonly fileName: string;
}): SnowballDirection | null {
  if (
    input.searchArm === 'BACKWARD_CITATION' ||
    /backward/i.test(input.fileName)
  ) {
    return 'BACKWARD';
  }
  if (
    input.searchArm === 'FORWARD_CITATION' ||
    /forward/i.test(input.fileName)
  ) {
    return 'FORWARD';
  }
  return null;
}

export function hasSeedDoi(doi: string | null | undefined): boolean {
  return Boolean(doi && doi.trim().length > 0);
}

export function selectSeedsForBulkChase(params: {
  readonly eligibleSeeds: ReadonlyArray<{
    readonly recordId: string;
    readonly doi: string | null;
  }>;
  readonly seedSelectionMode: 'ALL_WITH_DOI' | 'EXPLICIT_IDS';
  readonly requestedSeedIds?: ReadonlyArray<string>;
}): Result<{
  readonly selectedSeedIds: ReadonlyArray<string>;
  readonly excludedNoDoiSeedIds: ReadonlyArray<string>;
}> {
  const seedById = new Map(
    params.eligibleSeeds.map((s) => [s.recordId, s])
  );
  const excludedNoDoiSeedIds = params.eligibleSeeds
    .filter((s) => !hasSeedDoi(s.doi))
    .map((s) => s.recordId);

  if (params.seedSelectionMode === 'ALL_WITH_DOI') {
    const selectedSeedIds = params.eligibleSeeds
      .filter((s) => hasSeedDoi(s.doi))
      .map((s) => s.recordId);
    if (selectedSeedIds.length === 0) {
      return err(
        'VALIDATION_ERROR',
        'No eligible seed studies with a DOI found.'
      );
    }
    return ok({ selectedSeedIds, excludedNoDoiSeedIds });
  }

  const rawRequested = params.requestedSeedIds ?? [];
  const uniqueRequested = Array.from(
    new Set(rawRequested.map((id) => id.trim()).filter(Boolean))
  );
  if (uniqueRequested.length === 0) {
    return err(
      'VALIDATION_ERROR',
      'Select at least one seed study with a DOI.'
    );
  }

  for (const id of uniqueRequested) {
    const seed = seedById.get(id);
    if (!seed) {
      return err(
        'VALIDATION_ERROR',
        `Seed study ${id} is not an eligible Stage 2 include.`
      );
    }
    if (!hasSeedDoi(seed.doi)) {
      return err(
        'VALIDATION_ERROR',
        `Seed study ${id.slice(-8)} has no DOI and cannot be marked as chased by DOI bulk import.`
      );
    }
  }

  return ok({ selectedSeedIds: uniqueRequested, excludedNoDoiSeedIds });
}

function maxIsoDate(a: string | null, b: string | null): string | null {
  if (!a) return b;
  if (!b) return a;
  return a >= b ? a : b;
}

export function resolveSeedChaseState(params: {
  readonly linkBackwardDate: string | null;
  readonly linkForwardDate: string | null;
  readonly bulkBackward: SnowballBulkChaseRef | null;
  readonly bulkForward: SnowballBulkChaseRef | null;
}): {
  readonly backwardImportDate: string | null;
  readonly forwardImportDate: string | null;
  readonly isChased: boolean;
} {
  const backwardImportDate = maxIsoDate(
    params.linkBackwardDate,
    params.bulkBackward?.chasedDate ?? null
  );
  const forwardImportDate = maxIsoDate(
    params.linkForwardDate,
    params.bulkForward?.chasedDate ?? null
  );
  return {
    backwardImportDate,
    forwardImportDate,
    isChased: Boolean(backwardImportDate && forwardImportDate),
  };
}

export function sortAvailableBatchesForBulkLink(
  batches: ReadonlyArray<SnowballAvailableBatchDto>
): SnowballAvailableBatchDto[] {
  return [...batches].sort((a, b) => {
    const aCit =
      a.suggestedDirection !== null || a.prismaColumn === 'OTHER_METHODS'
        ? 1
        : 0;
    const bCit =
      b.suggestedDirection !== null || b.prismaColumn === 'OTHER_METHODS'
        ? 1
        : 0;
    if (aCit !== bCit) return bCit - aCit;
    return b.createdAt.localeCompare(a.createdAt);
  });
}
