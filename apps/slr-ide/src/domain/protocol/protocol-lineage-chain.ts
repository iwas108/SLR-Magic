import type { ProtocolVersion } from './protocol-version';
import {
  computeProtocolStageLineage,
  resolveStageSource,
  type ScreeningStage,
} from './protocol-lineage';

export interface StageSourceResolution {
  sourceVersionId: string;
  sourceSemver: string;
  isInherited: boolean;
}

/**
 * Resolves the effective source protocol version for a stage by walking the
 * parent chain and recomputing stage lineage from content and settings.
 */
export function resolveStageSourceChain(
  findById: (id: string) => ProtocolVersion | null | undefined,
  protocolVersionId: string,
  stage: ScreeningStage,
  visited = new Set<string>()
): StageSourceResolution {
  if (!protocolVersionId || visited.has(protocolVersionId)) {
    return { sourceVersionId: protocolVersionId, sourceSemver: '', isInherited: false };
  }
  visited.add(protocolVersionId);

  const version = findById(protocolVersionId);
  if (!version) {
    return { sourceVersionId: protocolVersionId, sourceSemver: '', isInherited: false };
  }

  if (
    version.parentVersionId &&
    version.semver !== '1.0.0' &&
    version.semver !== '1.1.0'
  ) {
    if (
      version.stageInheritance?.[stage] &&
      version.stageInheritance.STAGE_1?.parentFingerprint === null
    ) {
      return resolveStageSource(version, stage);
    }
    const parent = findById(version.parentVersionId);
    if (parent) {
      const entry = computeProtocolStageLineage(version, parent)[stage];
      if (entry.status === 'inherited') {
        const ancestor = resolveStageSourceChain(findById, parent.id, stage, visited);
        return {
          sourceVersionId: ancestor.sourceVersionId,
          sourceSemver: ancestor.sourceSemver,
          isInherited: true,
        };
      }
      return {
        sourceVersionId: version.id,
        sourceSemver: version.semver,
        isInherited: false,
      };
    }
  }

  if (version.stageInheritance?.[stage]) {
    return resolveStageSource(version, stage);
  }

  return {
    sourceVersionId: version.id,
    sourceSemver: version.semver,
    isInherited: false,
  };
}
