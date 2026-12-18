import {
  isStage4FieldItemList,
  type CoderType,
  type CodingDerivedVariables,
  type Stage4EvidenceItem,
  type Stage4ItemListItem,
  type Stage4Payload,
} from '@/domain/coding/types';
import { computeStudyCompleteness, type CompletenessPart } from './completeness';
import {
  buildAssetNodes,
  buildDeviceNodes,
  buildModelNodes,
  type SceneBadge,
  type SceneLink,
  type SceneNode,
} from './scene-builders';
import { buildSceneBadges, buildTopologyAndActuation } from './scene-links-badges';
import { buildSceneTwinContext, type SceneTwinContext } from './scene-context-builders';
import {
  buildVitalRings,
  computeWithinPaperPulseFromItems,
  resolveVitalHostId,
  type ScenePulse,
  type SceneRing,
} from './scene-vitals';
import type { AnatomyTemplate } from './template-schema';

export interface SceneProvenanceSummary {
  readonly sourceDbs: readonly string[];
  readonly searchArm: string;
  readonly stage1Decision: string | null;
  readonly stage1Actor: string;
  readonly stage2Decision: string | null;
  readonly stage2Actor: string;
  readonly fulltextState: string;
  readonly qaBand: string | null;
  readonly qaTotal: number | null;
  readonly codingStatus: string;
  readonly coderType: string | null;
}

export interface SceneModel {
  readonly recordId: string;
  readonly shortId: string;
  readonly citationKey: string;
  readonly title: string;
  readonly year: number | null;
  readonly templateId: string;
  readonly templateVersion: string;
  readonly templateFileName: string;
  readonly templateSha256: string;
  readonly codebookVersion: string;
  readonly codingId: string;
  readonly coderType: CoderType;
  readonly qaTotal: number | null;
  readonly qaMaxTotal?: number | null;
  readonly qaBand: string | null;
  readonly nodes: readonly SceneNode[];
  readonly links: readonly SceneLink[];
  readonly rings: readonly SceneRing[];
  readonly badges: readonly SceneBadge[];
  readonly completeness: readonly CompletenessPart[];
  readonly companions: readonly string[];
  readonly pulse: ScenePulse;
  readonly twinContext?: SceneTwinContext;
  readonly provenanceSummary?: SceneProvenanceSummary;
}

export interface BuildSceneModelInput {
  readonly recordId: string;
  readonly shortId: string;
  readonly citationKey: string;
  readonly title: string;
  readonly year: number | null;
  readonly codingId: string;
  readonly coderType: CoderType;
  readonly codebookVersion: string;
  readonly payload: Stage4Payload;
  readonly derived: CodingDerivedVariables;
  readonly qaTotal?: number | null;
  readonly qaMaxTotal?: number | null;
  readonly qaBand: string | null;
  readonly companionRecordIds: readonly string[];
  readonly template: AnatomyTemplate;
  readonly templateFileName: string;
  readonly templateSha256: string;
  readonly provenanceSummary?: SceneProvenanceSummary;
}

export function buildSceneModel(input: BuildSceneModelInput): SceneModel {
  const { payload, derived, template } = input;
  const evidenceMap = new Map<string, Stage4EvidenceItem>();
  for (const ev of payload.evidence) {
    evidenceMap.set(ev.id, ev);
  }

  const getItems = (fieldId: string): readonly Stage4ItemListItem[] => {
    const entry = payload.fields[fieldId];
    return entry && isStage4FieldItemList(entry) && entry.status === 'CODED' ? entry.items : [];
  };

  const hwItems = getItems(template.devices.source);
  const modelItems = getItems(template.models.source);
  const rtItems = getItems(template.vitals.source);

  const assetNodes = buildAssetNodes({ payload, derived, hwItems, evidenceMap, template });
  const deviceResult = buildDeviceNodes({ hwItems, evidenceMap, template });
  const modelResult = buildModelNodes({
    modelItems,
    deviceIdSet: deviceResult.deviceIdSet,
    evidenceMap,
    template,
  });

  const rings = buildVitalRings(payload, hwItems, evidenceMap, template);
  const pulse = computeWithinPaperPulseFromItems(rtItems, hwItems, template);
  const vitalHostId = resolveVitalHostId(hwItems, template);
  const topoResult = buildTopologyAndActuation({
    payload,
    deviceNodes: deviceResult.nodes,
    modelNodes: modelResult.nodes,
    hostId: vitalHostId !== 'host-unassigned' ? vitalHostId : deviceResult.hostId,
    pulseActive: pulse.active,
    evidenceMap,
    template,
  });
  const twinContext = buildSceneTwinContext({ payload, derived, evidenceMap, template });

  const nodes: SceneNode[] = [
    ...assetNodes,
    ...deviceResult.nodes,
    ...modelResult.nodes,
    ...topoResult.extraNodes,
  ];
  const badges = buildSceneBadges({
    payload,
    derived,
    qaBand: input.qaBand,
    companionRecordIds: input.companionRecordIds,
    evidenceMap,
    template,
  });
  const completeness = computeStudyCompleteness({
    template,
    nodes,
    rings,
    badges,
    topologyStatus: topoResult.topologyStatus,
    actuationStatus: topoResult.actuationStatus,
  });

  return {
    recordId: input.recordId,
    shortId: input.shortId,
    citationKey: input.citationKey,
    title: input.title,
    year: input.year,
    templateId: template.template_id,
    templateVersion: template.template_version,
    templateFileName: input.templateFileName,
    templateSha256: input.templateSha256,
    codebookVersion: input.codebookVersion,
    codingId: input.codingId,
    coderType: input.coderType,
    qaTotal: input.qaTotal ?? null,
    qaMaxTotal: input.qaMaxTotal ?? null,
    qaBand: input.qaBand?.trim() || null,
    nodes,
    links: topoResult.links,
    rings,
    badges,
    completeness,
    companions: [...input.companionRecordIds],
    pulse,
    twinContext,
    ...(input.provenanceSummary ? { provenanceSummary: input.provenanceSummary } : {}),
  };
}
