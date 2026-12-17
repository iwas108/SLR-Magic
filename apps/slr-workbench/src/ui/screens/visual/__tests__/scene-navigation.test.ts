import { MOUSE, PerspectiveCamera, TOUCH, Vector3 } from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { describe, expect, it, vi } from 'vitest';
import type { SceneModel } from '@/domain/visual/scene-model';
import { buildAnatomySceneGraph } from '../three/scene-graph-builder';
import { createMaterialPool } from '../three/scene-materials';
import {
  applyInteractionMode,
  clampControlsTarget,
  computeFocusCameraPose,
  interpolateCameraPose,
  layoutProjectedLabels,
  panCamera,
  projectSceneLabels,
  snapCameraTo,
  zoomCamera,
  type ProjectedSceneLabel,
} from '../three/scene-navigation';

function makeLabel(overrides: Partial<ProjectedSceneLabel> & { id: string }): ProjectedSceneLabel {
  return {
    text: overrides.id,
    zone: 'digital_edge',
    tier: 'detail',
    x: 320,
    y: 200,
    distance: 7,
    visible: true,
    ...overrides,
  };
}

describe('3D scene navigation & projected label layout', () => {
  it('reveals detail labels on zoom in Smart (zoom) mode and suppresses them at overview distance', () => {
    const primary = makeLabel({ id: 'host', tier: 'primary', distance: 15, x: 300, y: 120 });
    const farDetail = makeLabel({ id: 'ring-far', tier: 'detail', distance: 14.5, x: 300, y: 180 });
    const nearDetail = makeLabel({ id: 'ring-near', tier: 'detail', distance: 8.5, x: 300, y: 180 });

    const autoLayout = layoutProjectedLabels({
      labels: [primary, farDetail, nearDetail],
      densityMode: 'auto',
      width: 800,
      height: 500,
    });
    expect(autoLayout.map((p) => p.label.id)).toEqual(['host', 'ring-near']);
    expect(autoLayout[1]?.opacity).toBe(0.95);

    const allLayout = layoutProjectedLabels({
      labels: [primary, farDetail, nearDetail],
      densityMode: 'all',
      width: 800,
      height: 500,
    });
    expect(allLayout).toHaveLength(3);

    const offLayout = layoutProjectedLabels({
      labels: [primary, nearDetail],
      densityMode: 'off',
      width: 800,
      height: 500,
    });
    expect(offLayout).toEqual([]);
  });

  it('nudges vertically overlapping projected labels apart instead of stacking them', () => {
    const labels = [
      makeLabel({ id: 'primary', tier: 'primary', x: 320, y: 180 }),
      makeLabel({ id: 'detail-a', tier: 'detail', x: 325, y: 182 }),
      makeLabel({ id: 'detail-b', tier: 'detail', x: 330, y: 184 }),
    ];
    const placed = layoutProjectedLabels({ labels, densityMode: 'all', width: 800, height: 500 });
    expect(placed).toHaveLength(3);
    const ys = placed.map((p) => p.y).sort((a, b) => a - b);
    expect(ys[1]! - ys[0]!).toBeGreaterThanOrEqual(24);
    expect(ys[2]! - ys[1]!).toBeGreaterThanOrEqual(24);
  });

  it('clamps panCamera target within world bounds and clips off-screen anchors in projectSceneLabels', () => {
    const camera = new PerspectiveCamera(42, 800 / 500, 0.1, 120);
    camera.position.set(0, 7, 13);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();

    const controls = {
      target: new Vector3(0, 0, 0),
      update: vi.fn(),
    } as unknown as OrbitControls;

    for (let i = 0; i < 40; i++) {
      panCamera(camera, controls, 1, 0);
    }
    expect(controls.target.x).toBeLessThanOrEqual(18);
    expect(controls.target.x).toBeGreaterThan(0);

    const cam2 = new PerspectiveCamera(42, 800 / 500, 0.1, 120);
    cam2.position.set(0, 2, 10);
    cam2.lookAt(0, 0, 0);
    cam2.updateMatrixWorld();
    const projected = projectSceneLabels(
      [
        { id: 'in-view', text: 'In', zone: 'physical', tier: 'primary', pos: new Vector3(0, 0, 0) },
        { id: 'behind', text: 'Behind', zone: 'physical', tier: 'primary', pos: new Vector3(0, 0, 20) },
      ],
      cam2,
      800,
      500,
      false
    );
    expect(projected.find((p) => p.id === 'in-view')?.visible).toBe(true);
    expect(projected.find((p) => p.id === 'behind')?.visible).toBe(false);
  });

  it('resolves stacked labels near the bottom viewport edge without oscillating and configures pan/orbit mouse+touch bindings', () => {
    const bottomCluster = [
      makeLabel({ id: 'b1', tier: 'primary', x: 320, y: 235 }),
      makeLabel({ id: 'b2', tier: 'detail', x: 324, y: 238 }),
      makeLabel({ id: 'b3', tier: 'detail', x: 322, y: 240 }),
    ];
    const placed = layoutProjectedLabels({ labels: bottomCluster, densityMode: 'all', width: 640, height: 260 });
    expect(placed).toHaveLength(3);
    const ys = placed.map((p) => p.y).sort((a, b) => a - b);
    expect(ys[0]!).toBeGreaterThanOrEqual(56);
    expect(ys[1]! - ys[0]!).toBeGreaterThanOrEqual(24);
    expect(ys[2]! - ys[1]!).toBeGreaterThanOrEqual(24);

    // projectSceneLabels refreshes camera matrixWorldInverse even when caller moves camera without calling updateMatrixWorld
    const cam = new PerspectiveCamera(42, 800 / 500, 0.1, 120);
    cam.position.set(0, 2, 10);
    cam.lookAt(0, 0, 0);
    cam.updateMatrixWorld();
    const before = projectSceneLabels([{ id: 'origin', text: 'Origin', zone: 'physical', tier: 'primary', pos: new Vector3(0, 0, 0) }], cam, 800, 500, false);
    cam.position.set(4, 2, 10);
    cam.lookAt(4, 0, 0);
    const after = projectSceneLabels([{ id: 'origin', text: 'Origin', zone: 'physical', tier: 'primary', pos: new Vector3(0, 0, 0) }], cam, 800, 500, false);
    expect(after[0]!.x).toBeLessThan(before[0]!.x - 50);

    const mockControls = { enablePan: false, screenSpacePanning: false, panSpeed: 0, mouseButtons: {}, touches: {} } as unknown as OrbitControls;
    applyInteractionMode(mockControls, 'pan');
    expect(mockControls.mouseButtons.LEFT).toBe(MOUSE.PAN);
    expect(mockControls.touches.ONE).toBe(TOUCH.PAN);
    applyInteractionMode(mockControls, 'orbit');
    expect(mockControls.mouseButtons.LEFT).toBe(MOUSE.ROTATE);
    expect(mockControls.touches.ONE).toBe(TOUCH.ROTATE);
  });

  it('prevents label overlaps and CAD nav-pad collisions in dense 14-component studies', () => {
    const dense: ProjectedSceneLabel[] = [
      makeLabel({ id: 'p-host', tier: 'primary', x: 640, y: 260 }),
      makeLabel({ id: 'p-nav', tier: 'primary', x: 1180, y: 740 }),
      ...Array.from({ length: 12 }, (_, i) =>
        makeLabel({ id: `d-${i}`, tier: 'detail', x: 635 + (i % 3) * 14, y: 255 + (i % 4) * 6 })
      ),
      makeLabel({ id: 'd-near-nav', tier: 'detail', x: 1190, y: 750 }),
    ];
    const width = 1280;
    const height = 800;
    const placed = layoutProjectedLabels({ labels: dense, densityMode: 'all', width, height });
    expect(placed.length).toBeGreaterThanOrEqual(8);
    // Zero pairwise collisions among all placed labels
    for (let i = 0; i < placed.length; i++) {
      const a = placed[i]!;
      expect(a.y).toBeGreaterThanOrEqual(56);
      expect(a.y).toBeLessThanOrEqual(height - 42);
      expect(a.x > width - 156 && a.y > height - 118).toBe(false);
      for (let j = i + 1; j < placed.length; j++) {
        const b = placed[j]!;
        const overlaps = Math.abs(a.x - b.x) < 132 && Math.abs(a.y - b.y) < 24;
        expect(overlaps, `Labels ${a.label.id} and ${b.label.id} overlapped`).toBe(false);
      }
    }
  });

  it('clamps unbounded OrbitControls drag target while preserving camera offset, and flushes damping in snapCameraTo', () => {
    const camera = new PerspectiveCamera(42, 800 / 500, 0.1, 120);
    camera.position.set(50, -13, 53);
    const controls = {
      target: new Vector3(50, -20, 40),
      enableDamping: true,
      update: vi.fn(),
    } as unknown as OrbitControls;
    const offsetBefore = camera.position.clone().sub(controls.target);

    clampControlsTarget(camera, controls);
    expect(controls.target.x).toBe(18);
    expect(controls.target.y).toBe(-6);
    expect(controls.target.z).toBe(14);
    expect(camera.position.clone().sub(controls.target).distanceTo(offsetBefore)).toBeLessThan(1e-6);

    let dampingDuringUpdate: boolean | null = null;
    controls.update = vi.fn(() => {
      dampingDuringUpdate = controls.enableDamping;
      return true;
    });
    snapCameraTo(camera, controls, new Vector3(1, 2, 3), new Vector3(0, 0, 0));
    expect(dampingDuringUpdate).toBe(false);
    expect(controls.enableDamping).toBe(true);
    expect(camera.position.toArray()).toEqual([1, 2, 3]);
    expect(controls.target.toArray()).toEqual([0, 0, 0]);

    // zoomCamera clamps to [minDistance, maxDistance] and safely ignores zero-length offset
    const zoomControls = { target: new Vector3(0, 0, 0), minDistance: 2.2, maxDistance: 32, update: vi.fn() } as unknown as OrbitControls;
    camera.position.set(0, 0, 10);
    zoomCamera(camera, zoomControls, 0.05);
    expect(camera.position.length()).toBeCloseTo(2.2, 5);
    zoomCamera(camera, zoomControls, 100);
    expect(camera.position.length()).toBeCloseTo(32, 5);
    camera.position.set(0, 0, 0);
    zoomCamera(camera, zoomControls, 0.5);
    expect(camera.position.toArray()).toEqual([0, 0, 0]);
  });

  it('hides ghost power, data model, control paradigm, rings, and nodes consistently when showIdealGhost is false', () => {
    const ghostScene: SceneModel = {
      recordId: 'rec-ghost', shortId: 'rec-ghos', citationKey: 'Ghost2026', title: 'Ghost test',
      year: 2026, templateId: 'edge-dt-anatomy', templateVersion: '2.0.0', templateFileName: 'edge-dt-anatomy.v2.yaml',
      templateSha256: 'abc', codebookVersion: '2.3.0', codingId: 'c1', coderType: 'AI', qaTotal: null, qaBand: null,
      nodes: [
        { id: 'asset-main', kind: 'asset', zone: 'physical', shape: 'box', style: 'solid', label: 'Asset', status: 'R', evidence: [] },
        { id: 'host-unassigned', kind: 'device', zone: 'digital_edge', shape: 'NR', style: 'ghost', label: 'Host NR', status: 'N', evidence: [] },
      ],
      links: [
        { id: 'lk-nr', from: 'asset-main', to: 'host-unassigned', zone: 'bridge', kind: 'actuation', label: 'Act NR', animated: false, dashed: true, status: 'N', evidence: [] },
      ],
      rings: [
        { id: 'ring-lat', hostId: 'host-unassigned', dimension: 'LATENCY', status: 'R', style: 'lit', label: 'LATENCY', values: [] },
        { id: 'ring-mem', hostId: 'host-unassigned', dimension: 'MEMORY', status: 'N', style: 'empty_socket', label: 'MEMORY', values: [] },
      ],
      badges: [
        { id: 'badge-power_source', field: 'power_source', zone: 'digital_edge', label: 'Power', value: 'NR', status: 'N', evidence: [] },
        { id: 'badge-data_model', field: 'data_model', zone: 'bridge', label: 'DM', value: 'NR', status: 'N', evidence: [] },
      ],
      completeness: [], companions: [],
      pulse: { active: false, periodMs: 2000, sourceMetricType: null, verbatimLabel: 'no measured loop time' },
      twinContext: {
        twinLabel: 'DT_SELF', optimisation: [], controlParadigm: 'NR', resourceBudgets: [],
        barriers: [], footprintItems: [], coreTriadR: false, accuracyOffTargetAfterOptimisation: false,
        assetNatures: [], testSetting: 'NR', domainLabels: [],
      },
    };
    const pool = createMaterialPool('light');
    try {
      const withGhost = buildAnatomySceneGraph(ghostScene, pool, true);
      expect(withGhost.targetAnchors.has('node:host-unassigned')).toBe(true);
      expect(withGhost.targetAnchors.has('badge:badge-power_source')).toBe(true);
      expect(withGhost.targetAnchors.has('badge:badge-data_model')).toBe(true);
      expect(withGhost.targetAnchors.has('badge:badge-control_paradigm')).toBe(true);
      expect(withGhost.targetAnchors.has('ring:ring-mem')).toBe(true);
      withGhost.dispose();

      const withoutGhost = buildAnatomySceneGraph(ghostScene, pool, false);
      expect(withoutGhost.targetAnchors.has('node:host-unassigned')).toBe(false);
      expect(withoutGhost.targetAnchors.has('badge:badge-power_source')).toBe(false);
      expect(withoutGhost.targetAnchors.has('badge:badge-data_model')).toBe(false);
      expect(withoutGhost.targetAnchors.has('badge:badge-control_paradigm')).toBe(false);
      expect(withoutGhost.targetAnchors.has('ring:ring-mem')).toBe(false);
      expect(withoutGhost.targetAnchors.has('ring:ring-lat')).toBe(true);
      expect(withoutGhost.labelAnchors.some((l) => l.id === 'badge:power' || l.id === 'badge:data_model' || l.id === 'badge:control_paradigm')).toBe(false);
      withoutGhost.dispose();
    } finally {
      pool.dispose();
    }
  });

  it('computes clamped focus camera poses and cubic ease-out interpolation for fly-to targets', () => {
    const ringPose = computeFocusCameraPose(new Vector3(4, 0.5, 1), 'ring');
    expect(ringPose.target.toArray()).toEqual([4, 0.5, 1]);
    expect(ringPose.pos.distanceTo(ringPose.target)).toBeCloseTo(Math.hypot(1.6, 2.0, 2.8), 3);

    const nodePose = computeFocusCameraPose(new Vector3(25, -10, 20), 'node');
    expect(nodePose.target.toArray()).toEqual([18, -6, 14]);
    expect(nodePose.pos.distanceTo(nodePose.target)).toBeCloseTo(Math.hypot(2.2, 2.6, 4.0), 3);

    const from = { pos: new Vector3(0, 0, 10), target: new Vector3(0, 0, 0) };
    const mid = interpolateCameraPose(from, ringPose, 0.5);
    expect(mid.target.x).toBeCloseTo(4 * 0.875, 4);
    const end = interpolateCameraPose(from, ringPose, 2);
    expect(end.pos.toArray()).toEqual(ringPose.pos.toArray());
    expect(end.target.toArray()).toEqual(ringPose.target.toArray());
  });
});
