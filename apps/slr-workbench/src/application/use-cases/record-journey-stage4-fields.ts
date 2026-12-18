import type { JourneyDetailRawData } from '@/application/ports/journey-ports';
import {
  isStage4FieldItemList,
  isStage4FieldMeasurement,
  type Stage4EvidenceItem,
  type Stage4FieldEntry,
} from '@/domain/coding/types';
import type {
  JourneyHitlProvenanceEntry,
  JourneyRecordRowDto,
  JourneyStage4ExtractedField,
  JourneyStageQualityProof,
} from '@/domain/journey/types';
import type { Codebook } from '@/domain/protocol/codebook-types';
import type { ProtocolVersion } from '@/domain/protocol/protocol-version';
import { computeEffectiveScreeningStatus } from '@/domain/screening/effective-status';
import type { HumanDecision } from '@slr-magic/contracts';
import type { LoadedCodingPaperItem } from './coding-record-dataset';
import {
  extractPayloadQuotes,
  parseHumanQaScores,
  toDomainHumanDecisions,
} from './record-journey-detail-steps';

function formatFieldEntryValue(entry: Stage4FieldEntry): {
  readonly value: string;
  readonly evidenceIds: readonly string[];
} {
  if (isStage4FieldItemList(entry)) {
    if (entry.status === 'NR' || entry.items.length === 0) {
      return { value: 'NR', evidenceIds: [] };
    }
    const summary = entry.items
      .map((it) =>
        it.model_verbatim ??
        it.metric_verbatim ??
        it.value ??
        Object.entries(it)
          .filter(([k, v]) => k !== 'evidence_ids' && v !== undefined && v !== null && String(v).trim() !== '')
          .map(([k, v]) => `${k}: ${String(v)}`)
          .join(', ')
      )
      .filter(Boolean)
      .join(' | ');
    const evIds = Array.from(new Set(entry.items.flatMap((it) => it.evidence_ids ?? [])));
    return { value: summary || `${entry.items.length} item(s)`, evidenceIds: evIds };
  }
  if (isStage4FieldMeasurement(entry)) {
    if (entry.status === 'NR') return { value: 'NR', evidenceIds: entry.evidence_ids ?? [] };
    const valStr =
      entry.value !== undefined && entry.value !== null
        ? `${String(entry.value)}${entry.unit ? ` ${entry.unit}` : ''}`
        : entry.codes?.join(', ') || entry.other_text || 'NR';
    return { value: valStr, evidenceIds: entry.evidence_ids ?? [] };
  }
  const codes = entry.codes ?? [];
  const val = codes.includes('OTHER') && entry.other_text
    ? `OTHER (${entry.other_text})`
    : codes.length > 0
      ? codes.join(', ')
      : entry.other_text ?? 'NR';
  return { value: val, evidenceIds: entry.evidence_ids ?? [] };
}

/** Extracts structured Stage 4 fields + quote proofs for any codebook protocol. */
export function extractStructuredStage4Fields(
  codingItem: LoadedCodingPaperItem,
  codebook?: Codebook | null
): JourneyStage4ExtractedField[] {
  const evById = new Map<string, Stage4EvidenceItem>(
    codingItem.codingRecord.payload.evidence.map((e) => [e.id, e])
  );
  const labelByKey = new Map<string, string>(
    (codebook?.fields ?? []).map((f) => [f.id, f.question || f.id])
  );
  const out: JourneyStage4ExtractedField[] = [];
  for (const [key, entry] of Object.entries(codingItem.codingRecord.payload.fields)) {
    if (!entry) continue;
    const { value, evidenceIds } = formatFieldEntryValue(entry);
    const quotes = evidenceIds
      .map((id) => evById.get(id))
      .filter((e): e is Stage4EvidenceItem => Boolean(e))
      .map((e) => ({
        id: e.id,
        text: e.quote,
        page: e.page ?? null,
        matchStatus: e.quote_verified ?? 'UNVERIFIED',
      }));
    out.push({
      key,
      label: labelByKey.get(key) ?? key.replace(/_/g, ' '),
      value,
      quotes,
    });
  }
  return out;
}

/** Collects dynamic exclusion codes from protocol criteria and excluded journey rows. */
export function collectJourneyExclusionCodes(
  rows: readonly JourneyRecordRowDto[],
  protocol?: ProtocolVersion | null
): string[] {
  const codes = new Set<string>();
  for (const c of protocol?.criteria ?? []) {
    if (c.code.trim()) codes.add(c.code.trim());
  }
  for (const r of rows) {
    if (
      (r.terminalBucket === 'db_excluded_s1' ||
        r.terminalBucket === 'db_excluded_s2' ||
        r.steps.some((s) => s.status === 'EXCLUDED')) &&
      r.primaryReason &&
      r.primaryReason !== 'NONE'
    ) {
      codes.add(r.primaryReason);
    }
  }
  return Array.from(codes).sort();
}

/** Maps HITL Track A/B decisions to Journey detail provenance entries. */
export function mapHitlDecisionsToProvenance(
  decisions: readonly HumanDecision[]
): JourneyHitlProvenanceEntry[] {
  return decisions.map((d) => ({
    id: d.id,
    stage: d.stage,
    track: d.track,
    reviewerId: d.reviewerId,
    decision: d.decision,
    provenanceBadge: d.provenanceBadge,
    rationale: d.rationale,
    signedAt: d.signedAt,
  }));
}

export function mapJourneyQualityProof(
  raw: JourneyDetailRawData,
  qaMaxTotal?: number | null
): JourneyStageQualityProof | null {
  if (raw.record.primaryStudyRecordId !== null) {
    return {
      status: 'COMPANION_D23',
      primaryStudyRecordId: raw.record.primaryStudyRecordId,
      qaTotal: null,
      qaBand: null,
      actor: 'UNSCREENED',
      items: [],
      humanRationale: null,
    };
  }
  const results = raw.stageResults.filter((r) => r.stage === 'STAGE_3');
  const humans = toDomainHumanDecisions(raw, 'STAGE_3');
  if (results.length === 0 && humans.length === 0) return null;

  const eff = computeEffectiveScreeningStatus({
    recordId: raw.record.id,
    stageResults: results,
    humanDecisions: humans,
  });
  const latestAi = eff.latestStageResult;
  const latestHuman = eff.latestHumanDecision;
  const qaBand = eff.effectiveQaBand ?? null;
  const qaTotal = eff.effectiveQaTotal ?? null;
  const humanScores = parseHumanQaScores(latestHuman?.qaScoresJson);
  const payloadObj = (latestAi?.payload ?? {}) as Record<string, unknown>;
  const rawItems = (payloadObj.items ?? {}) as Record<string, Record<string, unknown>>;

  if (!latestHuman && eff.source === 'AI' && eff.outcomeStatus === 'NOT_ASSESSED') {
    return {
      status: 'PENDING',
      primaryStudyRecordId: null,
      qaTotal: null,
      qaBand: null,
      actor: 'UNSCREENED',
      items: [],
      humanRationale: null,
    };
  }

  let actor: JourneyStageQualityProof['actor'] = 'AI_ONLY';
  if (latestHuman) {
    const aiAssessed = latestAi && latestAi.outcomeStatus !== 'NOT_ASSESSED';
    const aiTotal = aiAssessed ? latestAi.qaTotal : null;
    const aiBand = aiAssessed ? latestAi.qaBand : null;
    const itemDiff = Boolean(
      aiAssessed &&
        Object.entries(rawItems).some(([code, val]) => {
          const hVal = humanScores[code] ?? humanScores[code.replace('-', '')];
          const aVal = val?.score !== undefined && val?.score !== null ? Number(val.score) : Number.NaN;
          return hVal !== undefined && Number.isFinite(aVal) && hVal !== aVal;
        })
    );
    const totalDiff = aiTotal !== null && latestHuman.qaTotal !== null && aiTotal !== latestHuman.qaTotal;
    const bandDiff = aiBand !== null && latestHuman.qaBand !== null && aiBand !== latestHuman.qaBand;
    actor = totalDiff || bandDiff || itemDiff ? 'HUMAN_OVERRIDDEN' : 'HUMAN_CONFIRMED';
  }

  const itemKeys = Object.keys(rawItems).length > 0
    ? Object.keys(rawItems)
    : Object.keys(humanScores).filter((k) => !k.includes('-'));

  return {
    status: 'ASSESSED',
    primaryStudyRecordId: null,
    qaTotal,
    qaMaxTotal: qaMaxTotal ?? null,
    qaBand,
    actor,
    items: itemKeys.map((code) => {
      const val = rawItems[code];
      const quotes = extractPayloadQuotes(val);
      const firstQuote = quotes[0] ?? null;
      const humanVal = humanScores[code] ?? humanScores[code.replace('-', '')];
      return {
        code,
        score: humanVal !== undefined ? String(humanVal) : String(val?.score ?? 'NR'),
        reasoning: String(val?.reasoning ?? ''),
        quote: firstQuote ? firstQuote.text : null,
        page: firstQuote ? firstQuote.page : (typeof val?.page === 'number' ? val.page : null),
      };
    }),
    humanRationale: latestHuman?.rationale || null,
  };
}
