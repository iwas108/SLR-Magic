import type { CodebookField, SlrViewerSnapshotV2 } from '@slr-magic/contracts';
import { buildJourneyFlowGraph } from '@/domain/journey/flow-builder';
import type {
  JourneyFlowGraph,
  JourneyStage4ExtractedField,
  JourneyStageQualityProof,
  RecordJourneyDetailDto,
} from '@/domain/journey/types';
import { DEFAULT_QA_THRESHOLDS } from '@/domain/protocol/protocol-version';
import type { Prisma2020FlowMetrics } from '@/domain/reporting/types';
import { computeQaBand } from '@/domain/screening/stage3-deriver';

export function deriveHydratedQa(
  quality: Record<string, unknown> | undefined,
  protocol: SlrViewerSnapshotV2['protocol'],
): { qaTotal: number | null; qaMaxTotal: number | null; qaBand: string | null } {
  const entries = Object.entries(quality ?? {});
  const nums = entries.map(([, v]) => (typeof v === 'number' ? v : Number(v))).filter(Number.isFinite);
  const qaTotal = nums.length > 0 ? nums.reduce((a, b) => a + b, 0) : null;
  const qaMaxTotal =
    protocol.qaRubric && protocol.qaRubric.length > 0
      ? protocol.qaRubric.reduce((sum, it) => sum + (it.maxScore ?? 1), 0)
      : null;
  if (qaTotal === null) return { qaTotal: null, qaMaxTotal, qaBand: null };
  const thresholds = protocol.qaThresholds
    ?? (qaMaxTotal && qaMaxTotal > 0 ? { highMin: qaMaxTotal * 0.75, moderateMin: qaMaxTotal * 0.5 } : DEFAULT_QA_THRESHOLDS);
  return { qaTotal, qaMaxTotal, qaBand: computeQaBand(qaTotal, thresholds) };
}

export function buildHydratedFlowGraph(
  arm: JourneyFlowGraph['arm'],
  metrics: Prisma2020FlowMetrics,
  snapshot: SlrViewerSnapshotV2,
): JourneyFlowGraph {
  const codedStage4Count = snapshot.records.filter((r) => r.finalStage === 4).length;
  return buildJourneyFlowGraph({
    arm,
    metrics,
    postImportMergedCount: 0,
    withheldStage4Count: 0,
    pendingStage4Count: Math.max(0, snapshot.records.length - codedStage4Count),
    s3AppraisedCount: snapshot.records.length,
    codedStage4Count,
  });
}

function mapExtractedFieldEntry(
  key: string,
  val: unknown,
  field: CodebookField | undefined,
  evIds: string[],
) {
  if (Array.isArray(val)) return [key, { codes: val.map(String), evidence_ids: evIds }];
  if (typeof val === 'boolean') return [key, { status: 'CODED', value: val, codes: [val ? 'YES' : 'NO'], evidence_ids: evIds }];
  if (typeof val === 'number') {
    return [key, { status: 'CODED', value: String(val), unit: field?.unit ?? '', evidence_ids: evIds }];
  }
  if (typeof val === 'object' && val !== null && 'value' in val) {
    return [
      key,
      {
        status: 'CODED',
        value: String((val as { value?: unknown }).value ?? ''),
        unit: String((val as { unit?: unknown }).unit ?? ''),
        evidence_ids: evIds,
      },
    ];
  }
  if (typeof val === 'object' && val !== null && 'quote' in val) {
    const qStr = String((val as { quote?: unknown }).quote ?? '');
    return [key, { status: 'CODED', value: qStr, codes: ['OTHER'], other_text: qStr, evidence_ids: evIds }];
  }
  if (field && (field.type === 'quote_anchored_text' || field.type === 'string')) {
    const sVal = String(val ?? '');
    return [key, { status: 'CODED', value: sVal, codes: ['OTHER'], other_text: sVal, evidence_ids: evIds }];
  }
  return [key, { codes: [String(val)], evidence_ids: evIds }];
}

export function buildHydratedCodingAndDetails(snapshot: SlrViewerSnapshotV2) {
  const fieldByKey = new Map(snapshot.protocol.codebook.fields.map((f) => [f.key, f]));
  const detailsByRecordId: Record<string, RecordJourneyDetailDto> = {};

  const codingItems = snapshot.records.map((r) => {
    const isInc = r.finalDecision.toUpperCase() === 'INCLUDE';
    const actor: 'AI_ONLY' | 'HUMAN_CONFIRMED' = r.provenanceBadge === 'PENDING' ? 'AI_ONLY' : 'HUMAN_CONFIRMED';
    const evidenceIdsByField = new Map<string, string[]>();
    const evidence = (r.verifiedQuotes ?? []).map((q, i) => {
      const id = `E${i + 1}`;
      const existing = evidenceIdsByField.get(q.fieldKey) ?? [];
      existing.push(id);
      evidenceIdsByField.set(q.fieldKey, existing);
      return {
        id,
        page: q.pageNumber,
        location: `Page ${q.pageNumber}`,
        quote: q.quoteText,
        quote_verified: (q.verified ? 'EXACT' : 'UNVERIFIED') as 'EXACT' | 'UNVERIFIED',
      };
    });

    const codingPayload = {
      evidence,
      fields: Object.fromEntries(
        Object.entries(r.extracted).map(([k, v]) =>
          mapExtractedFieldEntry(k, v, fieldByKey.get(k), evidenceIdsByField.get(k) ?? []),
        ),
      ),
    };

    const qualityEntries = Object.entries(r.quality ?? {});
    const { qaTotal, qaMaxTotal, qaBand } = deriveHydratedQa(r.quality, snapshot.protocol);
    const stage3: JourneyStageQualityProof = {
      status: qualityEntries.length > 0 ? 'ASSESSED' : 'PENDING',
      primaryStudyRecordId: null,
      qaTotal,
      qaMaxTotal,
      qaBand,
      actor,
      items: qualityEntries.map(([code, score]) => ({
        code,
        score: String(score),
        reasoning: '',
        quote: null,
        page: null,
      })),
      humanRationale: r.rationale ?? null,
    };

    const evById = new Map(evidence.map((e) => [e.id, e]));
    const extractedFields: JourneyStage4ExtractedField[] = Object.entries(r.extracted).map(([k, v]) => {
      const fMeta = fieldByKey.get(k);
      const valStr = Array.isArray(v)
        ? v.map(String).join(', ')
        : typeof v === 'object' && v !== null && 'value' in v
          ? `${String((v as { value?: unknown }).value ?? '')}${(v as { unit?: unknown }).unit ? ` ${String((v as { unit?: unknown }).unit)}` : ''}`
          : typeof v === 'object' && v !== null && 'quote' in v
            ? String((v as { quote?: unknown }).quote ?? '')
            : String(v ?? '');
      const quotes = (evidenceIdsByField.get(k) ?? [])
        .map((id) => evById.get(id))
        .filter((e): e is NonNullable<typeof e> => Boolean(e))
        .map((e) => ({ id: e.id, text: e.quote, page: e.page ?? null, matchStatus: e.quote_verified }));
      return { key: k, label: fMeta?.label ?? k, value: valStr, quotes };
    });

    detailsByRecordId[r.id] = {
      recordId: r.id,
      shortId: r.id,
      canonicalIntoId: null,
      primaryStudyRecordId: null,
      title: r.title,
      authors: r.authors.join(', '),
      year: r.year,
      venue: r.venue ?? '',
      doi: r.canonicalDoi,
      arm: 'DATABASES',
      isBenchmark: false,
      steps: [
        { stage: 'IN', status: 'PASSED', summary: 'Snapshot' },
        { stage: 'DEDUP', status: 'PASSED', summary: 'Canonical' },
        { stage: 'S1', status: 'PASSED', summary: 'Screened' },
        { stage: 'RET', status: 'PASSED', summary: 'Retrieved' },
        { stage: 'S2', status: isInc ? 'PASSED' : 'EXCLUDED', summary: r.finalDecision },
        { stage: 'S3', status: qaBand ? 'PASSED' : 'PENDING', summary: qaBand ?? 'Pending QA' },
        { stage: 'S4', status: r.finalStage === 4 ? 'PASSED' : 'PENDING', summary: r.provenanceBadge },
      ],
      stage0Sources: [],
      snowballLinks: [],
      snowballDescendants: [],
      dedupe: { canonicalTargetId: null, mergedChildren: [], companionRecords: [], decisions: [] },
      stage1: { effectiveDecision: r.finalDecision, actor, outcomeStatus: r.finalDecision, primaryReason: r.rationale ?? null, needsHuman: false, aiRun: null, criteria: [], humanDecision: null, v1Reference: null },
      retrieval: { effectiveStatus: 'RETRIEVED', notRetrievedReason: null, files: [], derivatives: [], events: [] },
      stage2: { effectiveDecision: r.finalDecision, actor, outcomeStatus: r.finalDecision, primaryReason: r.rationale ?? null, needsHuman: false, aiRun: null, criteria: [], humanDecision: null, v1Reference: null },
      stage3,
      stage4: {
        status: r.finalStage === 4 ? 'CODED' : 'PENDING',
        primaryStudyRecordId: null,
        coderType: r.provenanceBadge === 'PENDING' ? 'AI' : 'HUMAN',
        codebookVersion: snapshot.protocol.version,
        codebookSha256: snapshot.dataBlockSha256 ?? null,
        rCount: null,
        mCount: null,
        nCount: null,
        rmnDimensions: null,
        validationFlags: [],
        supersessionCount: 0,
        humanNote: r.rationale ?? null,
        extractedFields,
      },
      hitlProvenance: r.provenanceBadge !== 'PENDING'
        ? [{ id: `hitl-${r.id}`, stage: r.finalStage, track: 'SNAPSHOT', reviewerId: 'reviewer', decision: r.finalDecision, provenanceBadge: r.provenanceBadge, rationale: r.rationale ?? '', signedAt: snapshot.exportedAt }]
        : [],
      auditEvents: [],
    };

    return {
      record: { id: r.id, projectId: snapshot.projectId, title: r.title, authors: r.authors.join(', '), year: r.year, venue: r.venue ?? '', doi: r.canonicalDoi, canonicalIntoId: null, primaryStudyRecordId: null, createdAt: snapshot.exportedAt },
      hasFullText: false,
      fullTextSnippet: '',
      codingRecord: {
        id: `cr-${r.id}`,
        projectId: snapshot.projectId,
        recordId: r.id,
        protocolVersionId: snapshot.protocol.id,
        coderType: r.provenanceBadge === 'PENDING' ? 'AI' : 'HUMAN',
        coderId: r.provenanceBadge,
        codebookVersion: snapshot.protocol.version,
        codebookSha256: snapshot.dataBlockSha256 ?? '',
        promptTemplateId: 'stage4_system',
        promptHash: '',
        llmAuditLogId: null,
        payload: codingPayload,
        validation: { status: 'VALID', flags: [], unverifiedQuotes: [] },
        derived: {},
        studyStatus: r.provenanceBadge === 'PENDING' ? 'IN_REVIEW' : 'VERIFIED',
        status: 'VALID',
        codingRole: 'FULL_REVIEW',
        supersededBy: null,
        createdAt: snapshot.exportedAt,
      },
      coderType: r.provenanceBadge === 'PENDING' ? 'AI' : 'HUMAN',
      companionRecordIds: [],
      pages: [],
    };
  });

  return { codingItems, detailsByRecordId };
}
