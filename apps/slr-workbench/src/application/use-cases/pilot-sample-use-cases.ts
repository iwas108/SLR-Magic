import type { ScreeningUseCaseDeps } from './screening-dto';
import type {
  SampleMemberRecord,
  SampleRecord,
} from '@/domain/validation/types';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';

function nextId(deps: { clock: { nowMs(): number; randomBytes(n: number): Uint8Array } }): string {
  return generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10));
}

export interface PilotSampleInfo {
  readonly sample: SampleRecord;
  readonly members: readonly SampleMemberRecord[];
  readonly recordIds: readonly string[];
  readonly isLocked: boolean;
}

export function loadStage3_4PilotSample(
  deps: Pick<ScreeningUseCaseDeps, 'validation'> & { screening?: Pick<ScreeningUseCaseDeps['screening'], 'listRuns'> },
  projectId: string
): PilotSampleInfo | null {
  if (!deps.validation) return null;
  const existingSamples = deps.validation.listSamples(projectId);
  const existing =
    existingSamples.find(
      (s) => s.sampleType === 'STAGE3_4_PILOT'
    ) ??
    existingSamples.find(
      (s) => s.sampleType === 'BLIND_CODING'
    );
  if (!existing) return null;

  const members = deps.validation
    .listSampleMembers(projectId, existing.id)
    .sort((a, b) => a.sampleOrder - b.sampleOrder);

  const runs = deps.screening ? deps.screening.listRuns(projectId) : [];
  const isLocked = runs.some((r) => r.sampleId === existing.id);

  return {
    sample: existing,
    members,
    recordIds: members.map((m) => m.recordId),
    isLocked,
  };
}

export function createOrUpdateStage3_4PilotSample(
  deps: Pick<
    ScreeningUseCaseDeps,
    'clock' | 'identification' | 'screening' | 'validation' | 'auditEvents'
  >,
  projectId: string,
  params: {
    readonly recordIds?: readonly string[];
    readonly targetSize?: number;
    readonly seed?: string;
  }
): Result<PilotSampleInfo> {
  if (!deps.validation) {
    return err('VALIDATION_ERROR', 'Validation repository port missing.');
  }

  const existing = loadStage3_4PilotSample(deps, projectId);
  if (existing && existing.isLocked) {
    return err(
      'CONFLICT',
      'Stage 3 & 4 pilot sample has already been used by a run and is immutable.'
    );
  }

  const s2HumanDecisions = deps.screening.listHumanDecisions(projectId, 'STAGE_2');
  const latestS2Standard = new Map<string, (typeof s2HumanDecisions)[number]>();
  for (const h of s2HumanDecisions) {
    if (h.mode !== 'STANDARD') continue;
    const prev = latestS2Standard.get(h.recordId);
    if (!prev || prev.createdAt <= h.createdAt) {
      latestS2Standard.set(h.recordId, h);
    }
  }
  const s2HumanIncludes = new Set(
    Array.from(latestS2Standard.values())
      .filter((h) => h.decision === 'INCLUDE')
      .map((h) => h.recordId)
  );

  const allRecords = deps.identification ? deps.identification.listRecords(projectId) : [];
  const companionIds = new Set(
    allRecords
      .filter((r) => r.primaryStudyRecordId !== null && r.primaryStudyRecordId !== undefined)
      .map((r) => r.id)
  );

  let chosenRecordIds: readonly string[];

  if (params.recordIds !== undefined) {
    if (params.recordIds.length < 1 || params.recordIds.length > 30) {
      return err(
        'VALIDATION_ERROR',
        'Pilot sample size must be between 1 and 30 records.'
      );
    }

    const nonIncluded = params.recordIds.filter((id) => !s2HumanIncludes.has(id));
    if (nonIncluded.length > 0) {
      return err(
        'VALIDATION_ERROR',
        `All pilot records must have a confirmed human Stage 2 INCLUDE decision. Non-included records: ${nonIncluded.join(', ')}`
      );
    }

    const hasCompanions = params.recordIds.filter((id) => companionIds.has(id));
    if (hasCompanions.length > 0) {
      return err(
        'VALIDATION_ERROR',
        `Companion reports cannot be included in pilot samples: ${hasCompanions.join(', ')}`
      );
    }

    chosenRecordIds = [...params.recordIds];
  } else {
    // Auto-draw from human Stage 2 includes, omitting companions
    const candidateIds = Array.from(s2HumanIncludes).filter((id) => !companionIds.has(id)).sort();
    if (candidateIds.length === 0) {
      return err(
        'VALIDATION_ERROR',
        'No records with confirmed human Stage 2 INCLUDE decision available.'
      );
    }
    const targetSize = Math.min(
      Math.max(1, params.targetSize ?? 10),
      30,
      candidateIds.length
    );
    chosenRecordIds = candidateIds.slice(0, targetSize);
  }

  const nowIso = deps.clock.nowIso();
  const sampleId = nextId(deps);
  const sample: SampleRecord = {
    id: sampleId,
    projectId,
    sampleType: 'STAGE3_4_PILOT',
    stage: 'STAGE_3',
    seed: params.seed ?? 'stage3-4-pilot-default',
    targetSize: chosenRecordIds.length,
    populationSize: s2HumanIncludes.size,
    createdAt: nowIso,
  };

  const members: SampleMemberRecord[] = chosenRecordIds.map((recordId, idx) => ({
    id: nextId(deps),
    projectId,
    sampleId,
    recordId,
    sampleOrder: idx + 1,
    createdAt: nowIso,
  }));

  deps.validation.insertSampleWithMembers(projectId, sample, members);

  if (deps.auditEvents) {
    deps.auditEvents.insertProjectScoped(projectId, {
      id: nextId(deps),
      eventType: 'SAMPLE_DRAWN',
      entityType: 'sample',
      entityId: sample.id,
      payloadJson: JSON.stringify({
        sampleType: sample.sampleType,
        stage: sample.stage,
        targetSize: sample.targetSize,
        populationSize: sample.populationSize,
        recordIds: chosenRecordIds,
      }),
      createdAt: nowIso,
    });
  }

  return ok({
    sample,
    members,
    recordIds: chosenRecordIds,
    isLocked: false,
  });
}
