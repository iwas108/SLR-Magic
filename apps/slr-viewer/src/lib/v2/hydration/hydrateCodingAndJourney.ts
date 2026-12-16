import type { CodebookField, SlrViewerSnapshotV2 } from '@slr-magic/contracts';
import { buildJourneyFlowGraph } from '@/domain/journey/flow-builder';
import type {
  JourneyFlowGraph,
  JourneyStageQualityProof,
  RecordJourneyDetailDto,
} from '@/domain/journey/types';
import type { Prisma2020FlowMetrics } from '@/domain/reporting/types';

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
  if (typeof val === 'boolean') return [key, { codes: [val ? 'YES' : 'NO'], evidence_ids: evIds }];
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
    return [key, { codes: ['OTHER'], other_text: String((val as { quote?: unknown }).quote ?? ''), evidence_ids: evIds }];
  }
  if (field && (field.type === 'quote_anchored_text' || field.type === 'string')) {
    return [key, { codes: ['OTHER'], other_text: String(val ?? ''), evidence_ids: evIds }];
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
        quote_verified: (q.verified ? 'VERIFIED' : 'UNVERIFIED') as 'VERIFIED' | 'UNVERIFIED',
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

    const qaBand = r.provenanceBadge === 'HUMAN_VERIFIED' ? 'HIGH' : 'MODERATE';
    const qualityEntries = Object.entries(r.quality ?? {});
    const qaNums = qualityEntries.map(([, v]) => (typeof v === 'number' ? v : Number(v))).filter(Number.isFinite);
    const qaTotal = qaNums.length > 0 ? qaNums.reduce((a, b) => a + b, 0) : null;
    const stage3: JourneyStageQualityProof = {
      status: 'ASSESSED',
      primaryStudyRecordId: null,
      qaTotal,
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
        { stage: 'S1', status: 'PASSED', summary: 'Screened' },
        { stage: 'S2', status: isInc ? 'PASSED' : 'EXCLUDED', summary: r.finalDecision },
        { stage: 'S3', status: 'PASSED', summary: qaBand },
        { stage: 'S4', status: r.finalStage === 4 ? 'PASSED' : 'PENDING', summary: r.provenanceBadge },
      ],
      stage0Sources: [],
      snowballLinks: [],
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
      },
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
