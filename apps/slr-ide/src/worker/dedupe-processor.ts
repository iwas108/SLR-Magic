import type { AppContainer } from '@/infra/container';
import type {
  DedupeCheckRequestPayload,
  GeminiRequestRecord,
} from '@/domain/worker/gemini-requests-types';
import {
  computeTitleSimilarity,
  type FuzzyCandidatePair,
} from '@/domain/identification/fuzzy-dedupe';
import type { CanonicalRecord } from '@/domain/identification/types';
import { generateUlid } from '@/domain/shared/ulid';

export interface DedupeScanCache {
  readonly candidates: ReadonlyArray<FuzzyCandidatePair>;
  readonly scannedAt: string;
  readonly totalRecords: number;
  readonly threshold: number;
}

function shouldSkipPair(
  a: CanonicalRecord,
  b: CanonicalRecord,
  threshold: number,
  decidedSet: ReadonlySet<string>
): boolean {
  if (a.doiNorm !== null && b.doiNorm !== null && a.doiNorm !== b.doiNorm) {
    return true;
  }
  if (a.year !== null && b.year !== null && Math.abs(a.year - b.year) > 1) {
    return true;
  }
  const minLen = Math.min(a.titleNorm.length, b.titleNorm.length);
  const maxLen = Math.max(a.titleNorm.length, b.titleNorm.length);
  if (minLen / maxLen < threshold * 0.85) {
    return true;
  }
  const pairKey = a.id < b.id ? `${a.id}::${b.id}` : `${b.id}::${a.id}`;
  return decidedSet.has(pairKey);
}

function scanPairsForRecord(
  active: ReadonlyArray<CanonicalRecord>,
  i: number,
  threshold: number,
  decidedSet: ReadonlySet<string>,
  out: FuzzyCandidatePair[]
): void {
  const a = active[i]!;
  for (let j = i + 1; j < active.length; j += 1) {
    const b = active[j]!;
    if (shouldSkipPair(a, b, threshold, decidedSet)) continue;
    const score = computeTitleSimilarity(a.titleNorm, b.titleNorm);
    if (score >= threshold) {
      out.push({ recordAId: a.id, recordBId: b.id, similarityScore: score });
    }
  }
}

export async function processDedupeCheckRequest(
  container: AppContainer,
  request: GeminiRequestRecord
): Promise<void> {
  const projectId = request.projectId;
  if (!projectId) {
    container.geminiRequests.failRequest(
      request.id,
      'MISSING_PROJECT',
      'Project ID is required for duplicate check.',
      container.clock.nowIso()
    );
    return;
  }

  const payload = JSON.parse(
    request.payloadJson || '{}'
  ) as DedupeCheckRequestPayload;
  const threshold = payload.threshold ?? 0.72;
  const isCancelled = () =>
    container.geminiRequests.isRequestCancelled(request.id);

  const records = container.identification.listRecords(projectId);
  const existingDecisions =
    container.identification.listDedupeDecisions(projectId);
  const active = records.filter(
    (r) => r.canonicalIntoId === null && r.titleNorm.length >= 20
  );

  const decidedSet = new Set<string>();
  for (const d of existingDecisions) {
    const pairKey =
      d.recordAId < d.recordBId
        ? `${d.recordAId}::${d.recordBId}`
        : `${d.recordBId}::${d.recordAId}`;
    decidedSet.add(pairKey);
  }

  const candidates: FuzzyCandidatePair[] = [];
  const total = active.length;

  for (let i = 0; i < total; i += 1) {
    if (i % 25 === 0 && isCancelled()) {
      container.geminiRequests.cancelRequest(
        request.id,
        container.clock.nowIso()
      );
      return;
    }
    scanPairsForRecord(active, i, threshold, decidedSet, candidates);

    if (i % 20 === 0 || i === total - 1) {
      const progressPayload = {
        status: 'RUNNING',
        done: i + 1,
        total,
        countedRecords: i + 1,
        totalRecords: total,
        partialResult: { candidatesCount: candidates.length },
      };
      container.geminiRequests.updateProgress(
        request.id,
        JSON.stringify(progressPayload),
        container.clock.nowIso()
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  candidates.sort((x, y) => y.similarityScore - x.similarityScore);

  const finishIso = container.clock.nowIso();
  const cachePayload: DedupeScanCache = {
    candidates,
    scannedAt: finishIso,
    totalRecords: active.length,
    threshold,
  };
  container.appSettings.set(
    `identification.dedupe_candidates.${projectId}`,
    cachePayload,
    finishIso
  );

  const auditId = generateUlid(
    container.clock.nowMs(),
    container.clock.randomBytes(10)
  );
  container.auditEvents.insertProjectScoped(projectId, {
    id: auditId,
    eventType: 'DEDUPE_BATCH_SCAN_COMPLETED',
    entityType: 'project',
    entityId: projectId,
    payloadJson: JSON.stringify({
      totalRecords: active.length,
      candidatesFound: candidates.length,
      threshold,
    }),
    createdAt: finishIso,
  });

  container.geminiRequests.completeRequest(
    request.id,
    JSON.stringify({
      ok: true,
      candidatesCount: candidates.length,
      scannedRecordsCount: active.length,
    }),
    finishIso
  );
}
