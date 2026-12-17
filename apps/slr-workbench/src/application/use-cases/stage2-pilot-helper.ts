import { isFileEligibleForScreening } from '@/domain/fulltext/pdf-checks';
import {
  drawStratifiedRandomSample,
  type StratifiedSampleCandidate,
  type StratumSampleSummary,
} from '@/domain/screening/stratified-sample';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import type {
  SampleMemberRecord,
  SampleRecord,
} from '@/domain/validation/types';
import type {
  CanonicalRecord,
  ReferenceDecision,
} from '@/domain/identification/types';
import type { ScreeningUseCaseDeps } from './screening-dto';
import type { Stage2PilotEligibilityDto } from './validation-dto';

function nextId(deps: Pick<ScreeningUseCaseDeps, 'clock'>): string {
  return generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10));
}

import type { StoredFile } from '@/domain/fulltext/fulltext-rules';
import type {
  FileCheckDecisionRecord,
  FileCheckRecord,
} from '@/domain/fulltext/pdf-checks';

export function buildEligibleRecordIdSet(
  deps: Pick<ScreeningUseCaseDeps, 'fulltexts'>,
  projectId: string
): Set<string> {
  const files = deps.fulltexts.listFiles(projectId);
  if (files.length === 0) return new Set();

  const checks = deps.fulltexts.listFileChecks(projectId);
  const decisions = deps.fulltexts.listFileCheckDecisions(projectId);

  const latestCheckByFile = new Map<string, FileCheckRecord>();
  for (const c of checks) {
    const existing = latestCheckByFile.get(c.fileId);
    if (!existing || c.checkedAt > existing.checkedAt || (c.checkedAt === existing.checkedAt && c.id > existing.id)) {
      latestCheckByFile.set(c.fileId, c);
    }
  }

  const latestDecisionByFile = new Map<string, FileCheckDecisionRecord>();
  for (const d of decisions) {
    const existing = latestDecisionByFile.get(d.fileId);
    if (!existing || d.createdAt > existing.createdAt || (d.createdAt === existing.createdAt && d.id > existing.id)) {
      latestDecisionByFile.set(d.fileId, d);
    }
  }

  const latestFileByRecord = new Map<string, StoredFile>();
  for (const f of files) {
    const existing = latestFileByRecord.get(f.recordId);
    if (!existing || f.createdAt > existing.createdAt || (f.createdAt === existing.createdAt && f.id > existing.id)) {
      latestFileByRecord.set(f.recordId, f);
    }
  }

  const eligible = new Set<string>();
  for (const [recId, f] of latestFileByRecord.entries()) {
    if (isFileEligibleForScreening(latestCheckByFile.get(f.id) ?? null, latestDecisionByFile.get(f.id) ?? null)) {
      eligible.add(recId);
    }
  }
  return eligible;
}

export function isRecordPdfEligible(
  deps: Pick<ScreeningUseCaseDeps, 'fulltexts'>,
  projectId: string,
  recordId: string
): boolean {
  const latestFile = deps.fulltexts.findLatestFileByRecord(projectId, recordId);
  if (!latestFile) return false;
  const check = deps.fulltexts.findLatestCheckByFile(projectId, latestFile.id);
  const decision = deps.fulltexts.findLatestDecisionByFile(projectId, latestFile.id);
  return isFileEligibleForScreening(check, decision);
}

export function loadStage2PilotSample(
  deps: Pick<ScreeningUseCaseDeps, 'validation'>,
  projectId: string
): {
  readonly sample: SampleRecord;
  readonly members: readonly SampleMemberRecord[];
  readonly recordIds: readonly string[];
} | null {
  if (!deps.validation) return null;
  const existingSamples = deps.validation.listSamples(projectId);
  const existing = existingSamples.find(
    (s) => s.sampleType === 'STAGE2_PILOT' && s.stage === 'STAGE_2'
  );
  if (!existing) return null;
  const members = deps.validation
    .listSampleMembers(projectId, existing.id)
    .sort((a, b) => a.sampleOrder - b.sampleOrder);
  return {
    sample: existing,
    members,
    recordIds: members.map((m) => m.recordId),
  };
}

export function getStage2PilotEligibility(
  deps: Pick<
    ScreeningUseCaseDeps,
    'clock' | 'identification' | 'fulltexts' | 'auditEvents' | 'validation'
  >,
  projectId: string,
  preloaded?: {
    readonly canonicalRecords?: readonly CanonicalRecord[];
    readonly referenceDecisions?: readonly ReferenceDecision[];
    readonly samples?: readonly SampleRecord[];
  }
): Stage2PilotEligibilityDto {
  const allRecords =
    preloaded?.canonicalRecords ??
    deps.identification.listRecords(projectId).filter((r) => r.canonicalIntoId === null);
  const refDecisions = (
    preloaded?.referenceDecisions ?? deps.identification.listReferenceDecisions(projectId)
  ).filter((d) => d.stage === 'STAGE_2');
  const refMap = new Map<string, ReferenceDecision>();
  for (const d of refDecisions) if (!refMap.has(d.recordId)) refMap.set(d.recordId, d);

  const existingSamples =
    preloaded?.samples ?? (deps.validation ? deps.validation.listSamples(projectId) : []);
  const existing = existingSamples.find((s) => s.sampleType === 'STAGE2_PILOT' && s.stage === 'STAGE_2');
  const meta = existing ? extractPilotSampleMetadata(deps, projectId, existing.id) : null;
  const eligiblePdfs = buildEligibleRecordIdSet(deps, projectId);

  const includes = allRecords.filter((r) => refMap.get(r.id)?.decision === 'INCLUDE');
  const missingIncludes: Array<{ id: string; title: string; doi: string | null }> = [];
  let includedWithPdfCount = 0;
  for (const inc of includes) {
    if (eligiblePdfs.has(inc.id)) includedWithPdfCount++;
    else missingIncludes.push({ id: inc.id, title: inc.title, doi: inc.doi });
  }

  const exclusions = allRecords.filter((r) => refMap.get(r.id)?.decision === 'EXCLUDE');
  const exclusionStatsByCode = new Map<string, { availableCount: number; withPdfCount: number }>();
  let excludedWithPdfCount = 0;
  for (const exc of exclusions) {
    const code = refMap.get(exc.id)?.exclusionCode ?? 'UNKNOWN';
    const cur = exclusionStatsByCode.get(code) ?? { availableCount: 0, withPdfCount: 0 };
    const hasPdf = eligiblePdfs.has(exc.id);
    if (hasPdf) excludedWithPdfCount++;
    exclusionStatsByCode.set(code, { availableCount: cur.availableCount + 1, withPdfCount: cur.withPdfCount + (hasPdf ? 1 : 0) });
  }

  const exclusionStrata = Array.from(exclusionStatsByCode.entries())
    .map(([code, stats]) => ({
      code, availableCount: stats.availableCount, withPdfCount: stats.withPdfCount,
      drawnCount: meta?.drawnCountsByCode.get(code),
    }))
    .sort((a, b) => a.code.localeCompare(b.code));

  return {
    isDrawn: !!existing, sampleId: existing?.id ?? null, seed: existing?.seed ?? null,
    targetSize: existing?.targetSize ?? null, populationSize: existing?.populationSize ?? null,
    includedWithPdfCount, includedTotalCount: includes.length, missingIncludes,
    excludedWithPdfCount, excludedTotalCount: exclusions.length, exclusionStrata,
    strata: meta?.strata, overrideReason: meta?.overrideReason ?? null,
    canDrawWithoutOverride: includedWithPdfCount >= 42 && excludedWithPdfCount >= 40,
  };
}

function extractPilotSampleMetadata(
  deps: Pick<ScreeningUseCaseDeps, 'auditEvents'>,
  projectId: string,
  sampleId: string
) {
  const auditEvents = deps.auditEvents.listByProject(projectId);
  const drawEv = auditEvents.find((ev) => ev.eventType === 'SAMPLE_DRAWN' && ev.entityId === sampleId);
  let strata: readonly StratumSampleSummary[] | undefined;
  let overrideReason: string | null = null;
  const drawnCountsByCode = new Map<string, number>();
  if (drawEv) {
    try {
      const payload = JSON.parse(drawEv.payloadJson);
      if (Array.isArray(payload.strata)) strata = payload.strata;
      if (typeof payload.overrideReason === 'string') overrideReason = payload.overrideReason;
    } catch { /* ignore malformed payload */ }
  }
  if (strata) {
    for (const st of strata) drawnCountsByCode.set(st.arm, st.selectedCount);
  }
  return { strata, overrideReason, drawnCountsByCode };
}

export function drawStage2Pilot(
  deps: Pick<ScreeningUseCaseDeps, 'clock' | 'identification' | 'fulltexts' | 'auditEvents' | 'validation'>,
  projectId: string,
  options?: { readonly seed?: string; readonly overrideReason?: string }
): Result<{
  readonly sample: SampleRecord;
  readonly members: readonly SampleMemberRecord[];
  readonly recordIds: readonly string[];
  readonly strata: readonly StratumSampleSummary[];
}> {
  if (!deps.validation) return err('VALIDATION_ERROR', 'Validation repository port missing.');
  const allRecords = deps.identification.listRecords(projectId).filter((r) => r.canonicalIntoId === null);
  const refDecisions = deps.identification.listReferenceDecisions(projectId).filter((d) => d.stage === 'STAGE_2');
  const refMap = new Map<string, ReferenceDecision>();
  for (const d of refDecisions) if (!refMap.has(d.recordId)) refMap.set(d.recordId, d);

  const eligiblePdfs = buildEligibleRecordIdSet(deps, projectId);
  const includes = allRecords.filter((r) => refMap.get(r.id)?.decision === 'INCLUDE');
  const includedWithPdf = includes.filter((r) => eligiblePdfs.has(r.id));
  const missingIncludes = includes.filter((r) => !eligiblePdfs.has(r.id));
  const overrideReason = options?.overrideReason?.trim() || null;

  if (includedWithPdf.length < 42 && !overrideReason) {
    const missingList = missingIncludes.map((m) => `${m.id} ("${m.title}")`).join(', ');
    return err('VALIDATION_ERROR', `Cannot draw Stage 2 pilot: only ${includedWithPdf.length}/42 reference includes have an eligible PDF. Missing includes: [${missingList}]. A typed override reason is required.`);
  }

  const exclusions = allRecords.filter((r) => refMap.get(r.id)?.decision === 'EXCLUDE');
  const excludedWithPdf = exclusions.filter((r) => eligiblePdfs.has(r.id));
  if (excludedWithPdf.length < 40) {
    return err('VALIDATION_ERROR', `Cannot draw Stage 2 pilot: only ${excludedWithPdf.length} reference exclusions have an eligible PDF (need at least 40).`);
  }

  const seed = options?.seed?.trim() || 'stage2-pilot-seed-default';
  const candidates: StratifiedSampleCandidate[] = excludedWithPdf.map((r) => ({
    id: r.id, searchArm: refMap.get(r.id)?.exclusionCode ?? 'NONE',
  }));
  const drawnExclusions = drawStratifiedRandomSample({ candidates, targetSize: 40, seed });
  if (!drawnExclusions.ok) {
    return err('VALIDATION_ERROR', `Stratified random sample draw failed: ${drawnExclusions.error}`);
  }

  const selectedIncludes = includedWithPdf.slice(0, 42);
  const combinedRecordIds = [...selectedIncludes.map((r) => r.id), ...drawnExclusions.value.selectedRecordIds];
  const strata: StratumSampleSummary[] = [
    { arm: 'INCLUDE', populationCount: includes.length, selectedCount: selectedIncludes.length },
    ...drawnExclusions.value.strata,
  ];

  const nowIso = deps.clock.nowIso();
  const sampleId = nextId(deps);
  const sample: SampleRecord = {
    id: sampleId, projectId, sampleType: 'STAGE2_PILOT', stage: 'STAGE_2',
    seed, targetSize: combinedRecordIds.length, populationSize: includes.length + exclusions.length,
    createdAt: nowIso,
  };
  const members: SampleMemberRecord[] = combinedRecordIds.map((recordId, idx) => ({
    id: nextId(deps), projectId, sampleId, recordId, sampleOrder: idx + 1, createdAt: nowIso,
  }));

  deps.validation.insertSampleWithMembers(projectId, sample, members);
  deps.auditEvents.insertProjectScoped(projectId, {
    id: nextId(deps), eventType: 'SAMPLE_DRAWN', entityType: 'sample', entityId: sample.id,
    payloadJson: JSON.stringify({
      sampleType: sample.sampleType, stage: sample.stage, seed: sample.seed,
      targetSize: sample.targetSize, populationSize: sample.populationSize,
      includedCount: includedWithPdf.length, excludedSampleCount: drawnExclusions.value.selectedRecordIds.length,
      strata, overrideReason, missingIncludeIds: missingIncludes.map((m) => m.id),
    }),
    createdAt: nowIso,
  });

  return ok({ sample, members, recordIds: combinedRecordIds, strata });
}

export function drawOrLoadStage2PilotSample(
  deps: Pick<ScreeningUseCaseDeps, 'clock' | 'identification' | 'fulltexts' | 'auditEvents' | 'validation'>,
  projectId: string,
  options?: { readonly seed?: string; readonly forceRedraw?: boolean }
): { readonly sample: SampleRecord; readonly members: readonly SampleMemberRecord[]; readonly recordIds: readonly string[] } {
  if (!options?.forceRedraw) {
    const existing = loadStage2PilotSample(deps, projectId);
    if (existing) return existing;
  }
  const drawRes = drawStage2Pilot(deps, projectId, {
    seed: options?.seed,
    overrideReason: 'Automated test pilot draw',
  });
  if (!drawRes.ok) {
    throw new Error(`Failed to draw Stage 2 pilot sample: ${drawRes.error}`);
  }
  return drawRes.value;
}
