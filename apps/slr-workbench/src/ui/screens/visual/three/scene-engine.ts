import { Color, PerspectiveCamera, Raycaster, Scene, Vector2, WebGLRenderer } from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { SceneModel } from '@/domain/visual/scene-model';
import { buildAnatomySceneGraph, type BuiltSceneGraph, type PickTarget } from './scene-graph-builder';
import { createMaterialPool, type MaterialPool } from './scene-materials';
import {
  addStudioLighting, applyGraphSelectionAndBarriers, applyInteractionMode, buildProjectedLabelSignature, clampControlsTarget,
  computeFocusCameraPose, getCameraCoords, hasWebGlContext, interpolateCameraPose, panCamera, pickKey, projectSceneLabels,
  raycastVisibleTarget, snapCameraTo, zoomCamera,
  type CameraPreset, type HoveredSceneTarget, type InteractionMode, type ProjectedLabelsFrame, type ProjectedSceneLabel,
} from './scene-navigation';

export type { CameraPreset, HoveredSceneTarget, InteractionMode, PickTarget, ProjectedLabelsFrame, ProjectedSceneLabel };

export interface SceneRenderOptions {
  readonly theme: 'light' | 'dark';
  readonly showIdealGhost: boolean;
  readonly showBarriers?: boolean;
  readonly pausePulse: boolean;
  readonly selectedTarget: PickTarget | null;
}

export interface MountedAnatomyScene {
  setScene(scene: SceneModel, options: SceneRenderOptions): void;
  setTheme(theme: 'light' | 'dark'): void;
  setCameraPreset(preset: CameraPreset): void;
  focusTarget(target: PickTarget): boolean;
  setInteractionMode(mode: InteractionMode): void;
  panBy(dxScreen: number, dyScreen: number): void;
  zoomBy(factor: number): void;
  resetView(): void;
  setOptions(options: Partial<SceneRenderOptions>): void;
  capturePng(): string | null;
  dispose(): void;
}

export function mountAnatomyScene(
  container: HTMLElement,
  callbacks: {
    readonly onSelect: (t: PickTarget | null) => void;
    readonly onHover?: (h: HoveredSceneTarget | null) => void;
    readonly onProjectedLabels?: (frame: ProjectedLabelsFrame) => void;
  }
): MountedAnatomyScene | null {
  if (!hasWebGlContext()) return null;
  let renderer: WebGLRenderer;
  try {
    renderer = new WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'default', preserveDrawingBuffer: true });
  } catch {
    return null;
  }

  const width = Math.max(container.clientWidth || 640, 240);
  const height = Math.max(container.clientHeight || 420, 240);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(width, height);
  container.innerHTML = '';
  container.appendChild(renderer.domElement);

  const threeScene = new Scene();
  const camera = new PerspectiveCamera(42, width / height, 0.1, 120);
  const initCam = getCameraCoords('overview');
  camera.position.copy(initCam.pos);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(initCam.target);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxDistance = 32;
  controls.minDistance = 2.2;
  let interactionMode: InteractionMode = 'orbit';
  applyInteractionMode(controls, interactionMode);
  addStudioLighting(threeScene);

  let currentSceneModel: SceneModel | null = null;
  let currentOptions: SceneRenderOptions = { theme: 'light', showIdealGhost: true, showBarriers: false, pausePulse: false, selectedTarget: null };
  let pool: MaterialPool = createMaterialPool(currentOptions.theme);
  let graph: BuiltSceneGraph | null = null;
  threeScene.background = new Color(pool.palette.canvasBg);

  let lastLabelSignature = '';
  const emitProjected = (): void => {
    if (!graph || !callbacks.onProjectedLabels) return;
    const w = renderer.domElement.clientWidth || container.clientWidth || 640;
    const h = renderer.domElement.clientHeight || container.clientHeight || 420;
    const projected = projectSceneLabels(graph.labelAnchors, camera, w, h, Boolean(currentOptions.showBarriers));
    const sig = buildProjectedLabelSignature(projected, w, h);
    if (sig === lastLabelSignature) return;
    lastLabelSignature = sig;
    callbacks.onProjectedLabels({ labels: projected, width: w, height: h });
  };

  const applySelectionAndBarriers = (): void => {
    if (!graph) return;
    applyGraphSelectionAndBarriers({
      barriersGroup: graph.barriersGroup,
      selectionRing: graph.selectionRing,
      targetAnchors: graph.targetAnchors,
      showBarriers: Boolean(currentOptions.showBarriers),
      selectedTarget: currentOptions.selectedTarget,
    });
  };

  const rebuildGraph = (): void => {
    if (graph) { threeScene.remove(graph.root); graph.dispose(); graph = null; }
    lastLabelSignature = '';
    lastHoverKey = null;
    callbacks.onHover?.(null);
    if (!currentSceneModel) return;
    graph = buildAnatomySceneGraph(currentSceneModel, pool, currentOptions.showIdealGhost);
    threeScene.add(graph.root);
    applySelectionAndBarriers();
    emitProjected();
  };

  const raycaster = new Raycaster();
  const pointer = new Vector2();
  let downPos: { x: number; y: number } | null = null;
  let lastHoverKey: string | null = null;

  const pickAt = (clientX: number, clientY: number): PickTarget | null =>
    graph
      ? raycastVisibleTarget({ raycaster, pointer, camera, domElement: renderer.domElement, clickableMeshes: graph.clickableMeshes, clientX, clientY })
      : null;

  const onDown = (e: PointerEvent) => {
    flyState = null;
    downPos = { x: e.clientX, y: e.clientY };
    if (lastHoverKey !== null) {
      lastHoverKey = null;
      callbacks.onHover?.(null);
    }
  };
  const onWheel = () => {
    flyState = null;
  };
  const onUp = (e: PointerEvent) => {
    if (!downPos) return;
    const d = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
    downPos = null;
    if (d <= 5 && e.button === 0) callbacks.onSelect(pickAt(e.clientX, e.clientY));
  };
  const onMove = (e: PointerEvent) => {
    if (e.buttons !== 0) {
      renderer.domElement.style.cursor = 'grabbing';
      if (lastHoverKey !== null) { lastHoverKey = null; callbacks.onHover?.(null); }
      return;
    }
    const picked = pickAt(e.clientX, e.clientY);
    renderer.domElement.style.cursor = picked ? 'pointer' : interactionMode === 'pan' ? 'move' : 'grab';
    if (!callbacks.onHover || !graph) return;
    if (!picked) {
      if (lastHoverKey !== null) { lastHoverKey = null; callbacks.onHover(null); }
      return;
    }
    const key = pickKey(picked);
    const meta = graph.targetMeta.get(key);
    if (!meta) return;
    const rect = renderer.domElement.getBoundingClientRect();
    lastHoverKey = key;
    callbacks.onHover({ target: picked, meta, x: e.clientX - rect.left, y: e.clientY - rect.top });
  };
  const onLeave = () => {
    downPos = null;
    if (lastHoverKey !== null) { lastHoverKey = null; callbacks.onHover?.(null); }
  };
  renderer.domElement.addEventListener('pointerdown', onDown);
  renderer.domElement.addEventListener('wheel', onWheel, { passive: true });
  renderer.domElement.addEventListener('pointerup', onUp);
  renderer.domElement.addEventListener('pointermove', onMove);
  renderer.domElement.addEventListener('pointerleave', onLeave);
  renderer.domElement.addEventListener('pointercancel', onLeave);

  const resizeObserver = typeof ResizeObserver !== 'undefined'
    ? new ResizeObserver(() => {
        const w = Math.max(container.clientWidth, 240);
        const h = Math.max(container.clientHeight, 240);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
        emitProjected();
      })
    : null;
  resizeObserver?.observe(container);

  const reducedMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  let flyState: {
    startMs: number;
    durationMs: number;
    from: { pos: PerspectiveCamera['position']; target: OrbitControls['target'] };
    to: { pos: PerspectiveCamera['position']; target: OrbitControls['target'] };
  } | null = null;
  let rafId = 0;
  let frameCounter = 0;
  const startTime = performance.now();
  const animate = (now: number): void => {
    rafId = requestAnimationFrame(animate);
    if (flyState) {
      const progress = Math.min(1, Math.max(0, (now - flyState.startMs) / flyState.durationMs));
      const pose = interpolateCameraPose(flyState.from, flyState.to, progress);
      snapCameraTo(camera, controls, pose.pos, pose.target);
      if (progress >= 1) flyState = null;
    } else {
      controls.update();
      clampControlsTarget(camera, controls);
    }
    if (graph && !currentOptions.pausePulse && !reducedMotion) {
      const elapsed = Math.max(0, now - startTime);
      for (const p of graph.pulses) {
        const u = Math.min(0.999999, Math.max(0, (elapsed % p.periodMs) / p.periodMs));
        p.bead.position.copy(p.curve.getPointAt(u));
      }
    }
    renderer.render(threeScene, camera);
    if (frameCounter++ % 3 === 0) emitProjected();
  };
  rafId = requestAnimationFrame(animate);

  return {
    setScene(scene, options) {
      const themeChanged = options.theme !== currentOptions.theme;
      currentSceneModel = scene;
      currentOptions = options;
      if (themeChanged) {
        pool.dispose();
        pool = createMaterialPool(options.theme);
        threeScene.background = new Color(pool.palette.canvasBg);
      }
      rebuildGraph();
    },
    setTheme(theme) {
      if (theme === currentOptions.theme) return;
      currentOptions = { ...currentOptions, theme };
      pool.dispose();
      pool = createMaterialPool(theme);
      threeScene.background = new Color(pool.palette.canvasBg);
      rebuildGraph();
    },
    setCameraPreset(preset) {
      flyState = null;
      const { pos, target } = getCameraCoords(preset);
      snapCameraTo(camera, controls, pos, target);
      emitProjected();
    },
    focusTarget(target) {
      if (!graph) return false;
      const anchor = graph.targetAnchors.get(pickKey(target));
      if (!anchor) return false;
      const to = computeFocusCameraPose(anchor, target.kind);
      if (reducedMotion) { flyState = null; snapCameraTo(camera, controls, to.pos, to.target); emitProjected(); return true; }
      flyState = { startMs: performance.now(), durationMs: 420, from: { pos: camera.position.clone(), target: controls.target.clone() }, to };
      return true;
    },
    setInteractionMode(mode) { interactionMode = mode; applyInteractionMode(controls, mode); renderer.domElement.style.cursor = mode === 'pan' ? 'move' : 'grab'; },
    panBy(dxScreen, dyScreen) { flyState = null; panCamera(camera, controls, dxScreen, dyScreen); emitProjected(); },
    zoomBy(factor) { flyState = null; zoomCamera(camera, controls, factor); emitProjected(); },
    resetView() { flyState = null; const { pos, target } = getCameraCoords('overview'); snapCameraTo(camera, controls, pos, target); emitProjected(); },
    setOptions(partial) {
      const prevGhost = currentOptions.showIdealGhost;
      const prevTheme = currentOptions.theme;
      const prevBarriers = currentOptions.showBarriers;
      currentOptions = { ...currentOptions, ...partial };
      if (currentOptions.theme !== prevTheme) {
        pool.dispose();
        pool = createMaterialPool(currentOptions.theme);
        threeScene.background = new Color(pool.palette.canvasBg);
        rebuildGraph();
      } else if (currentOptions.showIdealGhost !== prevGhost) {
        rebuildGraph();
      } else {
        applySelectionAndBarriers();
        if (currentOptions.showBarriers !== prevBarriers) { lastLabelSignature = ''; emitProjected(); }
      }
    },
    capturePng() {
      try {
        return renderer.domElement.toDataURL('image/png');
      } catch {
        return null;
      }
    },
    dispose() {
      cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onDown);
      renderer.domElement.removeEventListener('wheel', onWheel);
      renderer.domElement.removeEventListener('pointerup', onUp);
      renderer.domElement.removeEventListener('pointermove', onMove);
      renderer.domElement.removeEventListener('pointerleave', onLeave);
      renderer.domElement.removeEventListener('pointercancel', onLeave);
      if (graph) graph.dispose();
      pool.dispose();
      controls.dispose();
      renderer.dispose();
    },
  };
}
