import { DirectionalLight, HemisphereLight, MOUSE, Raycaster, TOUCH, Vector2, Vector3, type Mesh, type Object3D, type PerspectiveCamera, type Scene } from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { SceneZone } from '@/domain/visual/scene-builders';
import type { ProjectedSceneLabel } from './scene-labels-layout';
export {
  layoutProjectedLabels,
  projectSceneLabels,
  type LabelAnchor,
  type LabelTier,
  type PlacedSceneLabel,
  type ProjectedLabelsFrame,
  type ProjectedSceneLabel,
} from './scene-labels-layout';

export type CameraPreset = 'overview' | 'physical' | 'bridge' | 'digital' | 'top';
export type InteractionMode = 'orbit' | 'pan';

export type PickTarget =
  | { readonly kind: 'node'; readonly id: string }
  | { readonly kind: 'ring'; readonly id: string }
  | { readonly kind: 'link'; readonly id: string }
  | { readonly kind: 'badge'; readonly id: string }
  | { readonly kind: 'barrier'; readonly id: string }
  | { readonly kind: 'context'; readonly id: string };

export interface ComponentHoverMeta {
  readonly title: string;
  readonly category: string;
  readonly summary: string;
  readonly zone: SceneZone;
}

export interface HoveredSceneTarget {
  readonly target: PickTarget;
  readonly meta: ComponentHoverMeta;
  readonly x: number;
  readonly y: number;
}

export function pickKey(target: PickTarget): string {
  return `${target.kind}:${target.id}`;
}

export function getCameraCoords(preset: CameraPreset): { pos: Vector3; target: Vector3 } {
  if (preset === 'physical') return { target: new Vector3(-4.8, 0.5, 0), pos: new Vector3(-4.8, 3.6, 5.8) };
  if (preset === 'bridge') return { target: new Vector3(-0.8, 0.6, 0.2), pos: new Vector3(-0.8, 3.8, 6.2) };
  if (preset === 'digital') return { target: new Vector3(4.2, 0.5, 0), pos: new Vector3(4.2, 3.8, 6.4) };
  if (preset === 'top') return { target: new Vector3(0.4, 0, 0), pos: new Vector3(0.4, 15.5, 0.1) };
  return { target: new Vector3(0.4, 0.4, 0), pos: new Vector3(0.4, 7.2, 13.0) };
}

export function applyInteractionMode(controls: OrbitControls, mode: InteractionMode): void {
  controls.enablePan = true;
  controls.screenSpacePanning = true;
  controls.panSpeed = 1.05;
  if (mode === 'pan') {
    controls.mouseButtons = { LEFT: MOUSE.PAN, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.ROTATE };
    controls.touches = { ONE: TOUCH.PAN, TWO: TOUCH.DOLLY_PAN };
  } else {
    controls.mouseButtons = { LEFT: MOUSE.ROTATE, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.PAN };
    controls.touches = { ONE: TOUCH.ROTATE, TWO: TOUCH.DOLLY_PAN };
  }
}

function clampAxis(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

export function clampControlsTarget(camera: PerspectiveCamera, controls: OrbitControls): void {
  const cx = clampAxis(controls.target.x, -18, 18);
  const cy = clampAxis(controls.target.y, -6, 12);
  const cz = clampAxis(controls.target.z, -14, 14);
  const dx = cx - controls.target.x;
  const dy = cy - controls.target.y;
  const dz = cz - controls.target.z;
  if (dx === 0 && dy === 0 && dz === 0) return;
  controls.target.set(cx, cy, cz);
  camera.position.x += dx;
  camera.position.y += dy;
  camera.position.z += dz;
}

export function snapCameraTo(
  camera: PerspectiveCamera,
  controls: OrbitControls,
  pos: Vector3,
  target: Vector3
): void {
  const prevDamping = controls.enableDamping;
  controls.enableDamping = false;
  camera.position.copy(pos);
  controls.target.copy(target);
  controls.update();
  camera.updateMatrixWorld();
  controls.enableDamping = prevDamping;
}

export function computeFocusCameraPose(
  anchor: Vector3,
  kind: PickTarget['kind']
): { pos: Vector3; target: Vector3 } {
  const target = new Vector3(
    clampAxis(anchor.x, -18, 18),
    clampAxis(anchor.y, -6, 12),
    clampAxis(anchor.z, -14, 14)
  );
  const closeKind = kind === 'ring' || kind === 'barrier' || kind === 'badge' || kind === 'context';
  const offset = closeKind ? new Vector3(1.6, 2.0, 2.8) : new Vector3(2.2, 2.6, 4.0);
  return { pos: target.clone().add(offset), target };
}

export function interpolateCameraPose(
  from: { readonly pos: Vector3; readonly target: Vector3 },
  to: { readonly pos: Vector3; readonly target: Vector3 },
  t: number
): { pos: Vector3; target: Vector3 } {
  const clamped = Math.min(1, Math.max(0, t));
  const eased = 1 - Math.pow(1 - clamped, 3);
  return {
    pos: from.pos.clone().lerp(to.pos, eased),
    target: from.target.clone().lerp(to.target, eased),
  };
}

export function panCamera(
  camera: PerspectiveCamera,
  controls: OrbitControls,
  dxScreen: number,
  dyScreen: number
): void {
  camera.updateMatrixWorld();
  const dist = Math.max(2, camera.position.distanceTo(controls.target));
  const step = dist * 0.14;
  const right = new Vector3().setFromMatrixColumn(camera.matrixWorld, 0).normalize();
  const up = new Vector3().setFromMatrixColumn(camera.matrixWorld, 1).normalize();
  const offset = new Vector3()
    .addScaledVector(right, dxScreen * step)
    .addScaledVector(up, dyScreen * step);
  controls.target.add(offset);
  camera.position.add(offset);
  clampControlsTarget(camera, controls);
  controls.update();
  camera.updateMatrixWorld();
}

export function zoomCamera(
  camera: PerspectiveCamera,
  controls: OrbitControls,
  factor: number
): void {
  const offset = camera.position.clone().sub(controls.target);
  if (offset.lengthSq() < 1e-12) return;
  const nextLen = Math.min(controls.maxDistance, Math.max(controls.minDistance, offset.length() * factor));
  offset.setLength(nextLen);
  camera.position.copy(controls.target).add(offset);
  controls.update();
  camera.updateMatrixWorld();
}

export function isObjectActuallyVisible(obj: Object3D): boolean {
  let curr: Object3D | null = obj;
  while (curr) {
    if (!curr.visible) return false;
    curr = curr.parent;
  }
  return true;
}

export function hasWebGlContext(): boolean {
  if (typeof document === 'undefined') return false;
  const canvas = document.createElement('canvas');
  try {
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

export function addStudioLighting(scene: Scene): void {
  const hemi = new HemisphereLight(0xffffff, 0xb0b8c4, 0.85);
  const keyLight = new DirectionalLight(0xffffff, 0.85);
  keyLight.position.set(6, 12, 8);
  const rimLight = new DirectionalLight(0xdbeafe, 0.35);
  rimLight.position.set(-8, 6, -6);
  scene.add(hemi, keyLight, rimLight);
}

export function raycastVisibleTarget(params: {
  readonly raycaster: Raycaster;
  readonly pointer: Vector2;
  readonly camera: PerspectiveCamera;
  readonly domElement: HTMLElement;
  readonly clickableMeshes: readonly Mesh[];
  readonly clientX: number;
  readonly clientY: number;
}): PickTarget | null {
  const { raycaster, pointer, camera, domElement, clickableMeshes, clientX, clientY } = params;
  const rect = domElement.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const visible = clickableMeshes.filter(isObjectActuallyVisible);
  const hits = raycaster.intersectObjects(visible, false);
  return (hits[0]?.object.userData.pickTarget as PickTarget | undefined) ?? null;
}

export function buildProjectedLabelSignature(
  projected: readonly ProjectedSceneLabel[],
  width: number,
  height: number
): string {
  return `${width}x${height}|` + projected
    .map((l) => `${l.id}:${Math.round(l.x)},${Math.round(l.y)},${Math.round(l.distance * 2)},${l.visible ? 1 : 0}`)
    .join('|');
}

export function applyGraphSelectionAndBarriers(params: {
  readonly barriersGroup: Object3D;
  readonly selectionRing: Object3D;
  readonly targetAnchors: ReadonlyMap<string, Vector3>;
  readonly showBarriers: boolean;
  readonly selectedTarget: PickTarget | null;
}): void {
  params.barriersGroup.visible = params.showBarriers;
  const sel = params.selectedTarget;
  const anchor = sel && !(sel.kind === 'barrier' && !params.showBarriers)
    ? params.targetAnchors.get(pickKey(sel))
    : undefined;
  if (anchor) {
    params.selectionRing.position.set(anchor.x, Math.max(0.22, anchor.y - 0.15), anchor.z);
    params.selectionRing.visible = true;
  } else {
    params.selectionRing.visible = false;
  }
}
