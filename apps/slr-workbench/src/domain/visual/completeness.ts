import type { AnatomyTemplate } from './template-schema';
import type { SceneBadge, SceneNode } from './scene-builders';
import type { SceneRing, SceneStatus } from './scene-vitals';

export interface CompletenessPart {
  readonly part: string;
  readonly label: string;
  readonly status: SceneStatus;
  readonly statusText: 'reported' | 'mentioned (not R)' | 'not reported' | 'not applicable';
}

function statusToText(status: SceneStatus): CompletenessPart['statusText'] {
  if (status === 'R') return 'reported';
  if (status === 'M') return 'mentioned (not R)';
  if (status === 'ABSENT') return 'not applicable';
  return 'not reported';
}

export function expandIdealBodyParts(template: AnatomyTemplate): string[] {
  const expanded: string[] = [];
  for (const part of template.ideal_body.parts) {
    if (part === 'vitals.*') {
      for (const dim of template.vitals.dimensions) {
        expanded.push(`vitals.${dim}`);
      }
    } else {
      expanded.push(part);
    }
  }
  return expanded;
}

export function computeStudyCompleteness(params: {
  readonly template: AnatomyTemplate;
  readonly nodes: readonly SceneNode[];
  readonly rings: readonly SceneRing[];
  readonly badges: readonly SceneBadge[];
  readonly topologyStatus: SceneStatus;
  readonly actuationStatus: SceneStatus;
}): CompletenessPart[] {
  const { template, nodes, rings, badges, topologyStatus, actuationStatus } = params;
  const parts = expandIdealBodyParts(template);

  return parts.map((part) => {
    if (part === 'asset') {
      const assetNode = nodes.find((n) => n.id === 'asset-main')!;
      const status: SceneStatus = assetNode.status;
      return { part, label: 'Physical asset', status, statusText: statusToText(status) };
    }
    if (part === 'twin_host') {
      const hasHost = nodes.some((n) => n.kind === 'device' && n.role === template.devices.highlight.role && n.status === 'R');
      const status: SceneStatus = hasHost ? 'R' : 'N';
      return { part, label: 'Edge twin host', status, statusText: statusToText(status) };
    }
    if (part === 'models') {
      const modelNodes = nodes.filter((n) => n.kind === 'model');
      const status: SceneStatus = modelNodes.length === 0 ? 'N' : modelNodes.some((m) => m.status === 'R') ? 'R' : 'M';
      return { part, label: 'Twin model(s)', status, statusText: statusToText(status) };
    }
    if (part === 'topology') {
      return { part, label: 'Edge-cloud topology', status: topologyStatus, statusText: statusToText(topologyStatus) };
    }
    if (part === 'actuation') {
      return { part, label: 'Actuation loop', status: actuationStatus, statusText: statusToText(actuationStatus) };
    }
    if (part.startsWith('vitals.')) {
      const dim = part.slice('vitals.'.length);
      const ring = rings.find((r) => r.dimension === dim);
      const status: SceneStatus = ring?.status ?? 'N';
      return { part, label: `Runtime: ${dim}`, status, statusText: statusToText(status) };
    }
    const badge = badges.find((b) => b.field === part);
    const status: SceneStatus = badge?.status ?? 'N';
    return { part, label: badge?.label ?? part, status, statusText: statusToText(status) };
  });
}

export function listGhostParts(completeness: readonly CompletenessPart[]): string[] {
  return completeness.filter((c) => c.status === 'N').map((c) => c.part);
}
