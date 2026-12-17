import type { CodebookDef } from '@/domain/coding/validate';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateIndependentCoreDetailCsv, generateIndependentCoreSummaryCsv } from '@/domain/validation/independent-core-export';
import { computeIndependentCoreAgreement } from '@/domain/validation/independent-core-check';
import type { AppSettingsRepositoryPort } from '../ports';
import { resolveStage4BlindLockState } from './independent-core-blindness';
import { loadIndependentCoreProvenance } from './independent-core-provenance';
import { collectCorePairs, collectFrozenPairsForSupersededSample } from './independent-core-supersession';
import type { ValidationUseCaseDeps } from './validation-dto';

export function exportIndependentCoreAgreementCsv(
  deps: ValidationUseCaseDeps & { readonly appSettings?: AppSettingsRepositoryPort },
  projectId: string,
  kind: 'detail' | 'summary',
  sampleId?: string
): Result<string> {
  if (!deps.projects.findById(projectId)) {
    return err('NOT_FOUND', `Project '${projectId}' was not found.`);
  }
  const sample = sampleId
    ? deps.validation.findSampleById(projectId, sampleId)
    : deps.validation
        .listSamples(projectId)
        .find((s) => s.sampleType === 'STAGE4_INDEPENDENT_CORE' && !s.supersededAt);
  if (!sample || sample.sampleType !== 'STAGE4_INDEPENDENT_CORE') {
    return err('NOT_FOUND', 'No Stage 4 independent core-field sample found.');
  }

  const allRecords = deps.identification.listRecords(projectId);
  const recordById = new Map(allRecords.map((r) => [r.id, r]));
  const titleByRecordId = new Map(allRecords.map((r) => [r.id, r.title]));
  const provenance = loadIndependentCoreProvenance(deps, projectId, sample, titleByRecordId);
  const activeProto = selectActiveProtocolVersion(deps.protocols.listByProject(projectId));
  const codebook = (activeProto?.codebook ?? { fields: [] }) as unknown as CodebookDef;

  const isSuperseded = Boolean(sample.supersededAt);
  const { pairs } = isSuperseded
    ? collectFrozenPairsForSupersededSample(deps, projectId, sample, provenance, recordById)
    : collectCorePairs(deps, projectId, provenance.activeMembers, recordById, activeProto?.id ?? null);
  const blindLocked = isSuperseded ? false : resolveStage4BlindLockState(deps, projectId).activeSampleLocked;
  const meta = {
    sampleId: sample.id,
    sampleStatus: (isSuperseded ? 'SUPERSEDED' : 'ACTIVE') as 'ACTIVE' | 'SUPERSEDED',
    supersededDecision: sample.supersededByDecision ?? null,
    supersededAt: sample.supersededAt ?? null,
    supersededReason: sample.supersededReason ?? null,
    poolScope: sample.poolScope ?? 'ALL_STAGE2_INCLUDES',
    poolFrozenAt: sample.poolFrozenAt ?? provenance.poolFrozenAt ?? null,
    blindLocked,
  };

  if (kind === 'summary') {
    const report = computeIndependentCoreAgreement(codebook, pairs, provenance.activeMembers.length);
    return ok(generateIndependentCoreSummaryCsv(sample.seed, report, provenance.roster, meta));
  }
  return ok(generateIndependentCoreDetailCsv(sample.seed, codebook, pairs, provenance.roster, meta));
}
