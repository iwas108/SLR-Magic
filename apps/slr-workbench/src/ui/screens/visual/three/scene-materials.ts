import {
  LineBasicMaterial,
  LineDashedMaterial,
  MeshStandardMaterial,
  type Material,
} from 'three';
import type { NodeStyle } from '@/domain/visual/scene-builders';

export interface VisualThemePalette {
  readonly canvasBg: number;
  readonly floorGrid: number;
  readonly bandRing: number;
  readonly plinthPhysical: number;
  readonly plinthDigitalEdge: number;
  readonly plinthDigitalOuter: number;
  readonly plinthEdge: number;
  readonly nodeSolid: number;
  readonly nodeWire: number;
  readonly nodeDimmed: number;
  readonly nodeGhost: number;
  readonly hostHighlight: number;
  readonly pcbBoard: number;
  readonly heatsinkMetal: number;
  readonly assetGlass: number;
  readonly ringR: number;
  readonly ringM: number;
  readonly ringN: number;
  readonly linkData: number;
  readonly linkActuation: number;
  readonly linkAdvisory: number;
  readonly linkGhost: number;
  readonly barrierPin: number;
  readonly selectedEmissive: number;
}

const LIGHT_PALETTE: VisualThemePalette = {
  canvasBg: 0xf1f4f7,
  floorGrid: 0xd5dce3,
  bandRing: 0x9aa5b1,
  plinthPhysical: 0xe6e2da,
  plinthDigitalEdge: 0xdce4ee,
  plinthDigitalOuter: 0xe4e8ed,
  plinthEdge: 0x7b8794,
  nodeSolid: 0x2b5c8f,
  nodeWire: 0x1d4ed8,
  nodeDimmed: 0x6c757d,
  nodeGhost: 0x9aa3ad,
  hostHighlight: 0x1d4ed8,
  pcbBoard: 0x1e6b52,
  heatsinkMetal: 0x52606d,
  assetGlass: 0x93c5fd,
  ringR: 0x137333,
  ringM: 0xb45309,
  ringN: 0x9aa3ad,
  linkData: 0x495057,
  linkActuation: 0x1d4ed8,
  linkAdvisory: 0x0f766e,
  linkGhost: 0x9aa3ad,
  barrierPin: 0xb91c1c,
  selectedEmissive: 0x2563eb,
};

const DARK_PALETTE: VisualThemePalette = {
  canvasBg: 0x14181d,
  floorGrid: 0x282f38,
  bandRing: 0x4b5563,
  plinthPhysical: 0x22252a,
  plinthDigitalEdge: 0x1d2530,
  plinthDigitalOuter: 0x1b2028,
  plinthEdge: 0x52606d,
  nodeSolid: 0x4f86c6,
  nodeWire: 0x60a5fa,
  nodeDimmed: 0x8b949e,
  nodeGhost: 0x5c6672,
  hostHighlight: 0x60a5fa,
  pcbBoard: 0x1f6f54,
  heatsinkMetal: 0x64748b,
  assetGlass: 0x3b82f6,
  ringR: 0x4ade80,
  ringM: 0xfbbf24,
  ringN: 0x5c6672,
  linkData: 0xadb5bd,
  linkActuation: 0x60a5fa,
  linkAdvisory: 0x2dd4bf,
  linkGhost: 0x5c6672,
  barrierPin: 0xf87171,
  selectedEmissive: 0x93c5fd,
};

export function getVisualThemePalette(theme: 'light' | 'dark'): VisualThemePalette {
  return theme === 'dark' ? DARK_PALETTE : LIGHT_PALETTE;
}

export interface MaterialPool {
  readonly palette: VisualThemePalette;
  readonly nodeMaterials: Record<NodeStyle, MeshStandardMaterial>;
  readonly plinthPhysical: MeshStandardMaterial;
  readonly plinthDigitalEdge: MeshStandardMaterial;
  readonly plinthDigitalOuter: MeshStandardMaterial;
  readonly plinthEdgeLine: LineBasicMaterial;
  readonly hostHighlighted: MeshStandardMaterial;
  readonly dimmed: MeshStandardMaterial;
  readonly pcbBoard: MeshStandardMaterial;
  readonly heatsinkMetal: MeshStandardMaterial;
  readonly assetGlass: MeshStandardMaterial;
  readonly modelLoopMarker: MeshStandardMaterial;
  readonly ringR: MeshStandardMaterial;
  readonly ringM: MeshStandardMaterial;
  readonly ringN: MeshStandardMaterial;
  readonly ringMAccentLine: LineDashedMaterial;
  readonly ringNLine: LineDashedMaterial;
  readonly linkData: MeshStandardMaterial;
  readonly linkActuation: MeshStandardMaterial;
  readonly linkDashed: LineDashedMaterial;
  readonly linkGhost: LineDashedMaterial;
  readonly barrierPin: MeshStandardMaterial;
  readonly pickInvisible: MeshStandardMaterial;
  readonly pulseBead: MeshStandardMaterial;
  readonly selectionRing: LineBasicMaterial;
  readonly floorBand: LineBasicMaterial;
  dispose(): void;
}

export function createMaterialPool(theme: 'light' | 'dark'): MaterialPool {
  const p = getVisualThemePalette(theme);
  const tracked: Material[] = [];
  const track = <T extends Material>(m: T): T => {
    tracked.push(m);
    return m;
  };

  const nodeMaterials: Record<NodeStyle, MeshStandardMaterial> = {
    solid: track(new MeshStandardMaterial({ color: p.nodeSolid, roughness: 0.42, metalness: 0.18 })),
    wireframe: track(new MeshStandardMaterial({ color: p.nodeWire, wireframe: true })),
    split: track(new MeshStandardMaterial({ color: p.nodeSolid, roughness: 0.42, metalness: 0.18 })),
    scaled: track(new MeshStandardMaterial({ color: p.nodeSolid, roughness: 0.48, metalness: 0.12 })),
    ghost: track(new MeshStandardMaterial({ color: p.nodeGhost, transparent: true, opacity: 0.25, wireframe: true })),
  };

  return {
    palette: p,
    nodeMaterials,
    plinthPhysical: track(new MeshStandardMaterial({ color: p.plinthPhysical, roughness: 0.85, metalness: 0.05 })),
    plinthDigitalEdge: track(new MeshStandardMaterial({ color: p.plinthDigitalEdge, roughness: 0.8, metalness: 0.08 })),
    plinthDigitalOuter: track(new MeshStandardMaterial({ color: p.plinthDigitalOuter, roughness: 0.85, metalness: 0.05 })),
    plinthEdgeLine: track(new LineBasicMaterial({ color: p.plinthEdge, transparent: true, opacity: 0.6 })),
    hostHighlighted: track(new MeshStandardMaterial({
      color: p.hostHighlight,
      emissive: p.hostHighlight,
      emissiveIntensity: 0.16,
      roughness: 0.35,
      metalness: 0.25,
    })),
    dimmed: track(new MeshStandardMaterial({ color: p.nodeDimmed, transparent: true, opacity: 0.62, roughness: 0.6 })),
    pcbBoard: track(new MeshStandardMaterial({ color: p.pcbBoard, roughness: 0.55, metalness: 0.1 })),
    heatsinkMetal: track(new MeshStandardMaterial({ color: p.heatsinkMetal, roughness: 0.35, metalness: 0.55 })),
    assetGlass: track(new MeshStandardMaterial({ color: p.assetGlass, transparent: true, opacity: 0.32, roughness: 0.15 })),
    modelLoopMarker: track(new MeshStandardMaterial({ color: p.linkActuation, emissive: p.linkActuation, emissiveIntensity: 0.25 })),
    ringR: track(new MeshStandardMaterial({ color: p.ringR, emissive: p.ringR, emissiveIntensity: 0.25, roughness: 0.3 })),
    ringM: track(new MeshStandardMaterial({ color: p.ringM, transparent: true, opacity: 0.5, roughness: 0.45 })),
    ringN: track(new MeshStandardMaterial({ color: p.ringN, transparent: true, opacity: 0.24, wireframe: true })),
    ringMAccentLine: track(new LineDashedMaterial({ color: p.ringM, dashSize: 0.18, gapSize: 0.12 })),
    ringNLine: track(new LineDashedMaterial({ color: p.ringN, dashSize: 0.12, gapSize: 0.14 })),
    linkData: track(new MeshStandardMaterial({ color: p.linkData, roughness: 0.5 })),
    linkActuation: track(new MeshStandardMaterial({ color: p.linkActuation, emissive: p.linkActuation, emissiveIntensity: 0.18 })),
    linkDashed: track(new LineDashedMaterial({ color: p.linkAdvisory, dashSize: 0.26, gapSize: 0.16 })),
    linkGhost: track(new LineDashedMaterial({ color: p.linkGhost, dashSize: 0.18, gapSize: 0.18 })),
    barrierPin: track(new MeshStandardMaterial({ color: p.barrierPin, roughness: 0.4 })),
    pickInvisible: track(new MeshStandardMaterial({ transparent: true, opacity: 0, depthWrite: false })),
    pulseBead: track(new MeshStandardMaterial({ color: p.linkActuation, emissive: p.linkActuation, emissiveIntensity: 0.7 })),
    selectionRing: track(new LineBasicMaterial({ color: p.selectedEmissive })),
    floorBand: track(new LineBasicMaterial({ color: p.bandRing, transparent: true, opacity: 0.45 })),
    dispose: () => {
      for (const m of tracked) m.dispose();
    },
  };
}
