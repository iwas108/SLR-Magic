import {
  HumanDecisionSchema,
  type QuoteSpan,
} from '@slr-magic/contracts';
import type { HitlDecisionRepositoryPort } from '@/application/ports/hitl-ports';
import {
  isStage4FieldItemList,
  isStage4FieldMeasurement,
  type CodingRecordEntity,
  type Stage4FieldEntry,
} from '@/domain/coding/types';
import type { Codebook } from '@/domain/protocol/codebook-types';
import type { HumanDecision as ScreeningHumanDecision, StageResult } from '@/domain/screening/types';

function stageNumber(stage: ScreeningHumanDecision['stage']): number {
  if (stage === 'STAGE_1') return 1;
  if (stage === 'STAGE_2') return 2;
  return 3;
}

function parseQaQuality(d: ScreeningHumanDecision): Record<string, unknown> {
  if (!d.qaScoresJson) return {};
  try {
    const parsed = JSON.parse(d.qaScoresJson) as Record<string, unknown>;
    return {
      ...parsed,
      ...(d.qaTotal !== null || d.qaBand !== null
        ? { _summary: { totalScore: d.qaTotal, band: d.qaBand } }
        : {}),
    };
  } catch {
    return {};
  }
}

/**
 * Mirrors an authoritative human Stage 1–3 review decision into `hitl_decisions`
 * (strictly human-authored decisions; AI proposals never enter this path).
 */
export function mirrorHumanScreeningToHitl(
  deps: { readonly hitlDecisions?: HitlDecisionRepositoryPort },
  projectId: string,
  decision: ScreeningHumanDecision,
  protocolVersionId?: string | null,
  latestStageResult?: StageResult | null,
): void {
  if (!deps.hitlDecisions) return;
  const pvId = (protocolVersionId ?? decision.protocolVersionId ?? '').trim();
  if (!pvId) return;

  const stg = stageNumber(decision.stage);
  const rawDec = (decision.decision ?? '').trim().toUpperCase();
  const normalizedDecision =
    stg === 3 ? 'INCLUDE' : rawDec === 'EXCLUDE' ? 'EXCLUDE' : 'INCLUDE';
  const extracted: Record<string, unknown> =
    normalizedDecision === 'EXCLUDE' && decision.primaryCode
      ? { _exclusionCode: decision.primaryCode }
      : {};
  const quality = stg === 3 ? parseQaQuality(decision) : {};
  const rationale = decision.rationale?.trim()
    ? decision.rationale.trim()
    : `Human Stage ${stg} review (${normalizedDecision})`;
  const verifiedQuotes: QuoteSpan[] = (latestStageResult?.quoteChecks ?? [])
    .filter((qc) => Boolean(qc.quote?.trim()))
    .map((qc) => ({
      fieldKey: qc.criterionCode || 'general',
      pageNumber:
        typeof qc.page === 'number' && Number.isInteger(qc.page) && qc.page >= 1
          ? qc.page
          : 1,
      quoteText: qc.quote.trim(),
      verified: Boolean(qc.quoteVerified),
    }));

  const validated = HumanDecisionSchema.parse({
    id: `hd_rev_${projectId}_${pvId}_s${stg}_${decision.recordId}`,
    projectId,
    paperId: decision.recordId,
    protocolVersionId: pvId,
    reviewerId: 'human-reviewer',
    track: 'TRACK_B_ADJUDICATION',
    stage: stg,
    decision: normalizedDecision,
    rationale,
    extracted,
    quality,
    verifiedQuotes,
    provenanceBadge: 'HUMAN_VERIFIED',
    signedAt: decision.createdAt,
  });
  deps.hitlDecisions.upsertDecision(projectId, validated);
}

function toStage4ExtractedValue(
  entry: Stage4FieldEntry | undefined,
  labelMap: ReadonlyMap<string, string> | undefined,
): unknown {
  if (!entry) return null;
  if ('codes' in entry && Array.isArray(entry.codes)) {
    return entry.codes.map((c) => labelMap?.get(c) ?? c);
  }
  if (isStage4FieldItemList(entry)) {
    return entry.items
      .map(
        (it) =>
          it.metric_verbatim ??
          it.model_verbatim ??
          it.dimension ??
          it.value ??
          'Item',
      )
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
  }
  if (isStage4FieldMeasurement(entry)) {
    if (entry.status === 'NR') return 'NR';
    if (typeof entry.value === 'boolean') return entry.value;
    if (typeof entry.value === 'number' && Number.isFinite(entry.value)) {
      return entry.unit ? `${entry.value} ${entry.unit}` : entry.value;
    }
    if (typeof entry.value === 'string' && entry.value.trim().length > 0) {
      return entry.unit ? `${entry.value} ${entry.unit}` : entry.value;
    }
    return entry.status ?? null;
  }
  return null;
}

/**
 * Mirrors a human/consensus Stage 4 coding record into `hitl_decisions`
 * with extracted codebook values and verified `[Page N]` proof quotes.
 */
export function mirrorHumanCodingToHitl(
  deps: { readonly hitlDecisions?: HitlDecisionRepositoryPort },
  projectId: string,
  codingRecord: CodingRecordEntity,
  codebook: Codebook,
): void {
  if (!deps.hitlDecisions) return;
  if (codingRecord.coderType !== 'HUMAN' && codingRecord.coderType !== 'CONSENSUS') return;
  if (!codingRecord.protocolVersionId) return;
  if (codingRecord.codingRole === 'BLIND_CORE_CHECK') return;

  const labelMaps = new Map<string, Map<string, string>>();
  for (const field of codebook.fields ?? []) {
    if (field.codes && field.codes.length > 0) {
      labelMaps.set(field.id, new Map(field.codes.map((c) => [c.code, c.label])));
    }
  }

  const extracted: Record<string, unknown> = {};
  for (const [fieldId, entry] of Object.entries(codingRecord.payload.fields ?? {})) {
    const val = toStage4ExtractedValue(entry, labelMaps.get(fieldId));
    if (val !== null) extracted[fieldId] = val;
  }

  const evidenceFieldMap = new Map<string, string>();
  for (const [fieldId, entry] of Object.entries(codingRecord.payload.fields ?? {})) {
    if (!entry) continue;
    if ('evidence_ids' in entry && Array.isArray(entry.evidence_ids)) {
      for (const eid of entry.evidence_ids) {
        if (!evidenceFieldMap.has(eid)) evidenceFieldMap.set(eid, fieldId);
      }
    } else if (isStage4FieldItemList(entry)) {
      for (const it of entry.items) {
        for (const eid of it.evidence_ids ?? []) {
          if (!evidenceFieldMap.has(eid)) evidenceFieldMap.set(eid, fieldId);
        }
      }
    }
  }

  const verifiedQuotes: QuoteSpan[] = [];
  for (const ev of codingRecord.payload.evidence ?? []) {
    const quoteText = ev.quote?.trim();
    if (!quoteText) continue;
    const locMatch = ev.location?.match(/\bpage\s+(\d+)/i);
    const parsedLocPage = locMatch?.[1] ? Number.parseInt(locMatch[1], 10) : 1;
    const pageNum =
      typeof ev.page === 'number' && Number.isInteger(ev.page) && ev.page >= 1
        ? ev.page
        : parsedLocPage >= 1
          ? parsedLocPage
          : 1;
    verifiedQuotes.push({
      fieldKey: evidenceFieldMap.get(ev.id) ?? 'general',
      pageNumber: pageNum,
      quoteText,
      verified:
        ev.quote_verified === 'EXACT' ||
        ev.quote_verified === 'FUZZY' ||
        ev.quote_verified === 'NORMALISED' ||
        ev.quote_verified === 'ELLIPSIS' ||
        ev.quote_verified === 'TABLE_CELLS' ||
        ev.quote_verified === 'NOT_REQUIRED' ||
        (ev.quote_verified === undefined && typeof ev.page === 'number'),
    });
  }

  const validated = HumanDecisionSchema.parse({
    id: `hd_code_${projectId}_${codingRecord.protocolVersionId}_s4_${codingRecord.recordId}`,
    projectId,
    paperId: codingRecord.recordId,
    protocolVersionId: codingRecord.protocolVersionId,
    reviewerId: codingRecord.coderId || 'human-coder',
    track: 'TRACK_B_ADJUDICATION',
    stage: 4,
    decision: 'INCLUDE',
    rationale: `Human Stage 4 coding (${codingRecord.studyStatus})`,
    extracted,
    quality: {},
    verifiedQuotes,
    provenanceBadge: 'HUMAN_VERIFIED',
    signedAt: codingRecord.createdAt,
  });
  deps.hitlDecisions.upsertDecision(projectId, validated);
}
