import type { JourneyRepositoryPort } from '@/application/ports/journey-ports';
import { isStage4FieldItemList, isStage4FieldMeasurement } from '@/domain/coding/types';
import { deriveRecordJourneyRow } from '@/domain/journey/record-journey-deriver';
import type { JourneyRecordRowDto } from '@/domain/journey/types';
import type { SceneProvenanceSummary } from '@/domain/visual/scene-model';
import type { LoadedCodingPaperItem } from './coding-record-dataset';
import { extractRmnDimensionStatuses } from './record-journey-detail-steps';

function rowToProvenanceSummary(
  row: JourneyRecordRowDto,
  coderType: string
): SceneProvenanceSummary {
  const s1 = row.steps.find((s) => s.stage === 'S1');
  const ret = row.steps.find((s) => s.stage === 'RET');
  const s2 = row.steps.find((s) => s.stage === 'S2');
  return {
    sourceDbs: row.sourceDb ? [row.sourceDb] : [],
    searchArm: row.arm,
    stage1Decision: s1?.summary ?? null,
    stage1Actor: row.decisionActor,
    stage2Decision: s2?.summary ?? null,
    stage2Actor: row.decisionActor,
    fulltextState: ret?.summary ?? 'Not reported',
    qaBand: row.qaBand,
    qaTotal: row.qaTotal ?? null,
    codingStatus: row.codingStatus,
    coderType,
  };
}

export function buildAnatomyProvenanceFromJourneyRows(
  rows: readonly JourneyRecordRowDto[],
  items: readonly LoadedCodingPaperItem[]
): ReadonlyMap<string, SceneProvenanceSummary> {
  const map = new Map<string, SceneProvenanceSummary>();
  if (items.length === 0) return map;
  const itemById = new Map(items.map((it) => [it.recordId, it]));
  for (const row of rows) {
    const codingItem = itemById.get(row.recordId);
    if (!codingItem) continue;
    map.set(row.recordId, rowToProvenanceSummary(row, codingItem.coderType));
  }
  return map;
}

export function buildAnatomyProvenanceMap(
  journey: JourneyRepositoryPort,
  projectId: string,
  protocolVersionId: string | undefined,
  items: readonly LoadedCodingPaperItem[]
): ReadonlyMap<string, SceneProvenanceSummary> {
  const map = new Map<string, SceneProvenanceSummary>();
  if (items.length === 0) return map;

  const itemById = new Map(items.map((it) => [it.recordId, it]));
  const records = journey.getJourneySnapshotRecordsForIds
    ? journey.getJourneySnapshotRecordsForIds(
        projectId,
        items.map((it) => it.recordId),
        protocolVersionId
      )
    : journey.getJourneySnapshotRecords(projectId, protocolVersionId).records;

  for (const rec of records) {
    const codingItem = itemById.get(rec.recordId);
    if (!codingItem) continue;
    const dims = extractRmnDimensionStatuses(codingItem.codingRecord.derived);
    const rCount = Object.values(dims).filter((v) => v === 'R').length;
    const row = deriveRecordJourneyRow({
      ...rec,
      coding: { status: 'CODED', rCount },
    });
    map.set(rec.recordId, rowToProvenanceSummary(row, codingItem.coderType));
  }

  return map;
}

export function extractStage4AnatomySummary(codingItem: LoadedCodingPaperItem): {
  readonly hostTier: string | null;
  readonly topology: string | null;
  readonly coreTriadR: boolean;
} {
  const fields = codingItem.codingRecord.payload.fields;
  const hwEntry = fields.hardware_units;
  let hostTier: string | null = null;
  if (hwEntry && isStage4FieldItemList(hwEntry) && hwEntry.status === 'CODED') {
    const hostUnit = hwEntry.items.find(
      (it) => String(it.role ?? '').trim().toUpperCase() === 'TWIN_HOST'
    );
    const rawTier = String(hostUnit?.tier ?? '').trim().toUpperCase();
    if (rawTier && rawTier !== 'NR') {
      hostTier = rawTier;
    }
  }
  const topoEntry = fields.topology;
  let topology: string | null = null;
  if (topoEntry && !isStage4FieldItemList(topoEntry) && !isStage4FieldMeasurement(topoEntry)) {
    const rawTopo = String(topoEntry.codes?.[0] ?? '').trim().toUpperCase();
    if (rawTopo && rawTopo !== 'NR') {
      topology = rawTopo;
    }
  }
  const d = codingItem.codingRecord.derived;
  const coreTriadR =
    d.status_LATENCY === 'R' && d.status_MEMORY === 'R' && d.status_ENERGY === 'R';
  return { hostTier, topology, coreTriadR };
}
