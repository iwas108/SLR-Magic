import type { SlrViewerSnapshotV2 } from '@slr-magic/contracts';
import { computePrisma2020Flow } from '@/domain/reporting/prisma-flow';
import { renderPrisma2020Svg } from '@/domain/reporting/prisma-svg';
import type { Prisma2020FlowMetrics } from '@/domain/reporting/types';

export function buildFallbackPrisma(snapshot: SlrViewerSnapshotV2): {
  metrics: Prisma2020FlowMetrics;
  svg: string;
} {
  const pc = snapshot.prismaCounts;
  const includedRecords = snapshot.records.filter((r) => r.finalDecision.toUpperCase() === 'INCLUDE');
  const includedIds = includedRecords.map((r) => r.id);
  const included = pc.studiesIncludedInReview ?? includedIds.length;
  const notRetrieved = pc.reportsNotRetrieved ?? 0;
  const dupes = pc.duplicatesRemoved ?? 0;
  const automationRemoved = typeof pc.automationIneligible === 'number' ? pc.automationIneligible : 0;
  const otherRemoved = typeof pc.otherRemovedBeforeScreening === 'number' ? pc.otherRemovedBeforeScreening : 0;
  const otherIdentified = pc.identifiedOtherMethods ?? pc.snowballingAdded ?? 0;

  const exclusionReasons: Array<{ reason: string; count: number }> = [];
  for (const [key, val] of Object.entries(pc)) {
    if (key.startsWith('reportsExcluded:') && typeof val === 'number' && val > 0) {
      exclusionReasons.push({ reason: key.slice('reportsExcluded:'.length), count: val });
    }
  }
  const exclusionTotal = exclusionReasons.reduce((sum, item) => sum + item.count, 0);
  const assessed = pc.reportsAssessedForEligibility ?? included + exclusionTotal;
  const stage2Excluded = Math.max(0, assessed - included);
  const sought = assessed + notRetrieved;
  const stage1Excluded = pc.recordsExcludedTitleAbstract ?? 0;
  const dbScreened = sought + stage1Excluded;
  const dbIdentified = dbScreened + dupes;
  const dbHitsReported = dbIdentified + automationRemoved + otherRemoved;

  const stage1Decisions: Array<{
    recordId: string;
    isOtherMethods: boolean;
    decision: 'INCLUDE' | 'EXCLUDE';
    source: 'HUMAN';
    primaryReason: string | null;
  }> = [];
  for (let i = 0; i < dbScreened; i++) {
    stage1Decisions.push({
      recordId: `s1-${i}`,
      isOtherMethods: false,
      decision: i < stage1Excluded ? 'EXCLUDE' : 'INCLUDE',
      source: 'HUMAN',
      primaryReason: i < stage1Excluded ? 'EC-1' : null,
    });
  }
  for (let i = 0; i < otherIdentified; i++) {
    stage1Decisions.push({
      recordId: `s1-om-${i}`,
      isOtherMethods: true,
      decision: 'EXCLUDE',
      source: 'HUMAN',
      primaryReason: 'EC-1',
    });
  }

  const stage2Decisions: Array<{
    recordId: string;
    isOtherMethods: boolean;
    decision: 'INCLUDE' | 'EXCLUDE';
    source: 'HUMAN';
    primaryReason: string | null;
  }> = [];
  for (let i = 0; i < included; i++) {
    stage2Decisions.push({
      recordId: includedIds[i] ?? `s2-inc-${i}`,
      isOtherMethods: false,
      decision: 'INCLUDE',
      source: 'HUMAN',
      primaryReason: null,
    });
  }
  const expandedExclCodes: string[] = [];
  for (const er of exclusionReasons) {
    for (let k = 0; k < er.count; k++) expandedExclCodes.push(er.reason);
  }
  for (let i = 0; i < stage2Excluded; i++) {
    stage2Decisions.push({
      recordId: `s2-exc-${i}`,
      isOtherMethods: false,
      decision: 'EXCLUDE',
      source: 'HUMAN',
      primaryReason: expandedExclCodes[i] ?? 'EC-2',
    });
  }

  const metrics = computePrisma2020Flow({
    projectName: snapshot.projectTitle,
    databaseSearches: [{ hitsReported: dbHitsReported, rowsImported: dbIdentified }],
    databaseRecordsIdentified: dbIdentified,
    databaseDuplicatesRemoved: dupes,
    databaseAutomationRemoved: automationRemoved,
    databaseOtherRemoved: otherRemoved,
    otherMethodsRecordsIdentified: otherIdentified,
    otherMethodsDuplicatesRemoved: 0,
    stage1Decisions,
    retrievalEvents: Array.from({ length: notRetrieved }, (_, i) => ({
      recordId: `nr-${i}`,
      isOtherMethods: false,
      retrieved: false,
      reason: 'Full text unavailable',
    })),
    stage2Decisions,
    stage3Decisions: snapshot.records.map((r) => ({
      recordId: r.id,
      qaBand: r.provenanceBadge === 'HUMAN_VERIFIED' ? 'HIGH' : 'MODERATE',
    })),
    finalIncludedRecordIds: new Set(includedIds),
    codedRecordIds: new Set(snapshot.records.filter((r) => r.finalStage === 4).map((r) => r.id)),
    protocolCriteria: [
      ...snapshot.protocol.inclusionCriteria.map((c) => ({ code: c.id, title: c.text })),
      ...snapshot.protocol.exclusionCriteria.map((c) => ({ code: c.id, title: c.text })),
      ...exclusionReasons.map((er) => ({ code: er.reason, title: er.reason })),
    ],
  });

  return { metrics, svg: renderPrisma2020Svg(metrics) };
}

export function buildHydratedProtocolVersion(snapshot: SlrViewerSnapshotV2) {
  return {
    id: snapshot.protocol.id,
    projectId: snapshot.projectId,
    versionNumber: 1,
    semver: snapshot.protocol.version,
    status: snapshot.protocol.frozenAt ? 'FROZEN' : 'DRAFT',
    contentSha256: snapshot.dataBlockSha256 ?? 'v2-snapshot',
    createdAt: snapshot.exportedAt,
    frozenAt: snapshot.protocol.frozenAt ?? null,
    criteria: [
      ...snapshot.protocol.inclusionCriteria.map((c) => ({ code: c.id, type: 'INCLUSION', label: c.text })),
      ...snapshot.protocol.exclusionCriteria.map((c) => ({ code: c.id, type: 'EXCLUSION', label: c.text })),
    ],
    codebook: {
      codebook_id: `${snapshot.projectId}-cb`,
      version: snapshot.protocol.version,
      fields: snapshot.protocol.codebook.fields.map((f) => {
        if (f.type === 'number_with_unit') {
          return { id: f.key, section: 'Codebook', question: f.description || f.label, type: 'measurement' as const, codes: [] };
        }
        if (f.type === 'multi_enum') {
          return { id: f.key, section: 'Codebook', question: f.description || f.label, type: 'multi_choice' as const, codes: (f.enumValues ?? []).map((v) => ({ code: v, label: v })) };
        }
        if (f.type === 'boolean') {
          return { id: f.key, section: 'Codebook', question: f.description || f.label, type: 'single_choice' as const, codes: [{ code: 'YES', label: 'Yes' }, { code: 'NO', label: 'No' }] };
        }
        if (f.type === 'enum') {
          return { id: f.key, section: 'Codebook', question: f.description || f.label, type: 'single_choice' as const, codes: (f.enumValues ?? []).map((v) => ({ code: v, label: v })) };
        }
        return { id: f.key, section: 'Codebook', question: f.description || f.label, type: 'single_choice' as const, codes: [{ code: 'OTHER', label: 'Text / Quote' }] };
      }),
    },
    prompts: { stage1System: '', stage1User: '', stage2System: '', stage2User: '', stage3System: '', stage3User: '', stage4System: '', stage4User: '' },
    qaRubric: { items: [], passThreshold: 0 },
  };
}
