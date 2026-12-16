import type { ProtocolRepositoryPort } from '../ports';
import {
  diffFindsChangesForStage,
  diffProtocolVersions,
} from '@/domain/protocol/protocol-diff';
import {
  compareStageChanges,
  computeProtocolStageLineage,
  SCREENING_STAGES,
  type ScreeningStage,
} from '@/domain/protocol/protocol-lineage';
import { resolveStageSourceChain } from '@/domain/protocol/protocol-lineage-chain';

export function resolveStageSourceVersion(
  protocols: ProtocolRepositoryPort,
  projectId: string,
  protocolVersionId: string,
  stage: ScreeningStage
): { sourceVersionId: string; sourceSemver: string; isInherited: boolean } {
  return resolveStageSourceChain(
    (id) => protocols.findById(projectId, id),
    protocolVersionId,
    stage
  );
}

export interface StageFreezeSummaryItem {
  readonly stage: ScreeningStage;
  readonly status: 'own' | 'inherited';
  readonly label: string;
  readonly changes: readonly string[];
  readonly warning?: string;
}

export interface PreFreezeSummaryDto {
  readonly canFreeze: boolean;
  readonly parentSemver: string | null;
  readonly changeNote: string;
  readonly stages: readonly StageFreezeSummaryItem[];
}

export function getPreFreezeSummary(
  protocols: ProtocolRepositoryPort,
  projectId: string,
  protocolVersionId: string
): PreFreezeSummaryDto | null {
  const version = protocols.findById(projectId, protocolVersionId);
  if (!version) return null;

  const parent = version.parentVersionId
    ? protocols.findById(projectId, version.parentVersionId)
    : null;

  const lineage = computeProtocolStageLineage(version, parent);
  const diff = parent ? diffProtocolVersions(parent, version) : null;
  const stages: StageFreezeSummaryItem[] = SCREENING_STAGES.map((st) => {
    const entry = lineage[st];
    const changes = parent ? compareStageChanges(version, parent, st) : [];
    const hasDiffChange = diff ? diffFindsChangesForStage(diff, st) : true;
    let label: string;
    let warning: string | undefined;

    if (entry.status === 'inherited') {
      label = 'inherited (identical)';
    } else if (parent !== null && !hasDiffChange) {
      warning =
        'fingerprint differs from parent but Diff & Export detects no changes';
      label = `own (warning: ${warning})`;
    } else if (changes.length > 0) {
      label = `own (changed: ${changes.join(', ')})`;
    } else {
      label = `own (initial)`;
    }

    return {
      stage: st,
      status: entry.status,
      label,
      changes,
      warning,
    };
  });

  return {
    canFreeze: version.status === 'DRAFT',
    parentSemver: parent?.semver ?? null,
    changeNote: version.changeNote,
    stages,
  };
}
