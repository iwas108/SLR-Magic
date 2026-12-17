'use client';

import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { Compiled3DScene, Scene3DNode } from '@slr-magic/visual';

export interface GenericScene3DCanvasHandle {
  capturePng: () => string | null;
}

export const GenericScene3DCanvas = React.forwardRef<
  GenericScene3DCanvasHandle,
  {
    readonly scene: Compiled3DScene;
    readonly dark: boolean;
    readonly selectedNodeId?: string;
    readonly onSelectNode?: (node: Scene3DNode) => void;
    readonly onWebGLUnavailable?: () => void;
  }
>(function GenericScene3DCanvas(
  { scene, dark, selectedNodeId, onSelectNode, onWebGLUnavailable },
  ref,
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hovered, setHovered] = useState<{ label: string; count: number; x: number; y: number } | null>(null);

  useImperativeHandle(ref, () => ({
    capturePng: () => {
      try {
        return canvasRef.current ? canvasRef.current.toDataURL('image/png') : null;
      } catch {
        return null;
      }
    },
  }));

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let disposed = false;
    let animId = 0;
    let cleanupFns: Array<() => void> = [];

    void Promise.all([
      import('three'),
      import('three/examples/jsm/controls/OrbitControls.js'),
    ]).then(([THREE, { OrbitControls }]) => {
      if (disposed || !containerRef.current) return;
      const width = container.clientWidth || 760;
      const height = container.clientHeight || 420;

      let renderer: InstanceType<typeof THREE.WebGLRenderer>;
      try {
        renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
      } catch {
        onWebGLUnavailable?.();
        return;
      }
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(width, height);
      renderer.setClearColor(dark ? 0x121417 : 0xf8f9fa, 1);
      container.innerHTML = '';
      container.appendChild(renderer.domElement);
      canvasRef.current = renderer.domElement;

      const threeScene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 200);
      camera.position.set(8, 7, 11);

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      controls.target.set(0, 1.2, 0);

      threeScene.add(new THREE.AmbientLight(0xffffff, 0.75));
      const dirLight = new THREE.DirectionalLight(0xffffff, 0.9);
      dirLight.position.set(8, 15, 10);
      threeScene.add(dirLight);
      threeScene.add(new THREE.GridHelper(16, 16, dark ? 0x2f353d : 0xcbd5e1, dark ? 0x23272d : 0xe2e8f0));

      const meshes: Array<{ mesh: InstanceType<typeof THREE.Mesh>; node: Scene3DNode }> = [];
      for (const node of scene.nodes) {
        const isSelected = node.id === selectedNodeId;
        const h = Math.max(0.4, Math.min(6, node.height));
        const geom =
          scene.layout === 'cluster_spheres'
            ? new THREE.SphereGeometry(Math.max(0.35, Math.min(1.4, node.radius)), 24, 18)
            : new THREE.BoxGeometry(Math.max(0.45, node.radius), h, Math.max(0.45, node.radius));
        const mat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(node.color),
          roughness: 0.35,
          metalness: 0.1,
          emissive: isSelected ? new THREE.Color(node.color) : new THREE.Color(0x000000),
          emissiveIntensity: isSelected ? 0.35 : 0,
        });
        const mesh = new THREE.Mesh(geom, mat);
        mesh.position.set(node.x, scene.layout === 'cluster_spheres' ? node.y + 0.5 : h / 2, node.z);
        threeScene.add(mesh);
        meshes.push({ mesh, node });
      }

      const raycaster = new THREE.Raycaster();
      const pointer = new THREE.Vector2();
      const pick = (ev: PointerEvent): Scene3DNode | null => {
        const rect = renderer.domElement.getBoundingClientRect();
        pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
        pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointer, camera);
        const hits = raycaster.intersectObjects(meshes.map((m) => m.mesh), false);
        if (hits.length === 0) return null;
        return meshes.find((m) => m.mesh === hits[0]!.object)?.node ?? null;
      };

      const onMove = (ev: PointerEvent) => {
        const hit = pick(ev);
        if (!hit) { setHovered(null); renderer.domElement.style.cursor = 'grab'; return; }
        const rect = renderer.domElement.getBoundingClientRect();
        renderer.domElement.style.cursor = 'pointer';
        setHovered({ label: hit.label, count: hit.paperCount, x: ev.clientX - rect.left, y: ev.clientY - rect.top });
      };
      const onClick = (ev: PointerEvent) => {
        const hit = pick(ev);
        if (hit) onSelectNode?.(hit);
      };
      renderer.domElement.addEventListener('pointermove', onMove);
      renderer.domElement.addEventListener('click', onClick);

      const ro = new ResizeObserver(() => {
        const w = container.clientWidth || 760;
        const h = container.clientHeight || 420;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      });
      ro.observe(container);

      const animate = () => {
        if (disposed) return;
        animId = requestAnimationFrame(animate);
        controls.update();
        renderer.render(threeScene, camera);
      };
      animate();

      cleanupFns = [
        () => ro.disconnect(),
        () => renderer.domElement.removeEventListener('pointermove', onMove),
        () => renderer.domElement.removeEventListener('click', onClick),
        () => controls.dispose(),
        () => renderer.dispose(),
        () => { canvasRef.current = null; },
      ];
    });

    return () => {
      disposed = true;
      cancelAnimationFrame(animId);
      cleanupFns.forEach((fn) => fn());
    };
  }, [scene, dark, selectedNodeId, onSelectNode, onWebGLUnavailable]);

  return (
    <div className="relative w-full h-[420px] rounded border border-default overflow-hidden bg-canvas">
      <div ref={containerRef} data-testid="threejs-3d-canvas" className="w-full h-full" />
      {hovered && (
        <div
          className="pointer-events-none absolute z-10 px-2.5 py-1.5 rounded border border-default bg-surface shadow text-xs text-primary"
          style={{ left: hovered.x + 12, top: Math.max(8, hovered.y - 28) }}
        >
          <span className="font-semibold">{hovered.label}</span> · {hovered.count} papers
        </div>
      )}
    </div>
  );
});
