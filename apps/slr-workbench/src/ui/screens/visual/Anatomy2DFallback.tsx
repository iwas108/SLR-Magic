'use client';

import React from 'react';
import type { SceneModel } from '@/domain/visual/scene-model';
import {
  formatBarrierLabel,
  formatDimensionLabel,
  formatNodeKindLabel,
  formatSceneNodeLabel,
  formatStatusLabel,
  formatVisualLabel,
} from './visual-labels';
import type { AnatomySelection } from './visual-types';

export interface Anatomy2DFallbackProps {
  readonly scene: SceneModel;
  readonly selectedTarget: AnatomySelection;
  readonly onSelect: (target: AnatomySelection) => void;
  readonly webglNotice?: string | null;
}

function statusStroke(status: string): string {
  if (status === 'R') return 'var(--status-include-text)';
  if (status === 'M') return 'var(--status-review-text)';
  return 'var(--border-strong)';
}

function statusFill(status: string): string {
  if (status === 'R') return 'var(--status-include-bg)';
  if (status === 'M') return 'url(#m-hatch-pattern)';
  return 'transparent';
}

export function Anatomy2DFallback({
  scene,
  selectedTarget,
  onSelect,
  webglNotice,
}: Anatomy2DFallbackProps): React.ReactElement {
  const physicalNodes = scene.nodes.filter((n) => n.zone === 'physical' && n.kind !== 'model');
  const bridgeNodes = scene.nodes.filter((n) => n.zone === 'bridge' && n.kind !== 'model');
  const edgeDevices = scene.nodes.filter((n) => n.zone === 'digital_edge' && n.kind !== 'model');
  const models = scene.nodes.filter((n) => n.kind === 'model');
  const outerNodes = scene.nodes.filter((n) => n.zone === 'digital_outer' && n.kind !== 'model');

  const maxColRows = Math.max(
    physicalNodes.length,
    bridgeNodes.length + 1,
    edgeDevices.length + models.length,
    outerNodes.length,
    3
  );
  const diagramHeight = Math.max(300, 108 + maxColRows * 56);
  const ringsY = diagramHeight - 38;

  const nodeCoords = new Map<string, { x: number; y: number }>();
  physicalNodes.forEach((n, i) => nodeCoords.set(n.id, { x: 112, y: 74 + i * 54 }));
  bridgeNodes.forEach((n, i) => nodeCoords.set(n.id, { x: 295, y: 128 + i * 54 }));
  edgeDevices.forEach((n, i) => nodeCoords.set(n.id, { x: 495, y: 74 + i * 54 }));
  models.forEach((n, i) => nodeCoords.set(n.id, { x: 495, y: 74 + edgeDevices.length * 54 + i * 48 }));
  outerNodes.forEach((n, i) => nodeCoords.set(n.id, { x: 695, y: 74 + i * 54 }));

  const renderNodeBox = (n: (typeof scene.nodes)[number], x: number, y: number, w: number, h: number) => (
    <g
      key={n.id}
      tabIndex={0}
      role="button"
      aria-label={`${formatNodeKindLabel(n.kind)}: ${formatSceneNodeLabel(n)}`}
      onClick={() => onSelect({ kind: 'node', id: n.id })}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect({ kind: 'node', id: n.id }); } }}
      className="cursor-pointer"
    >
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        rx="5"
        fill={statusFill(n.status)}
        stroke={selectedTarget?.kind === 'node' && selectedTarget.id === n.id ? 'var(--accent-primary)' : statusStroke(n.status)}
        strokeWidth={(selectedTarget?.kind === 'node' && selectedTarget.id === n.id) || n.highlighted ? 2.5 : 1.5}
        strokeDasharray={n.style === 'ghost' ? '4 4' : undefined}
      />
      <text x={x + w / 2} y={y + 18} textAnchor="middle" fontSize="11" fontWeight="600" fill="var(--text-primary)">
        {formatSceneNodeLabel(n).slice(0, 26)}
      </text>
      <text x={x + w / 2} y={y + 33} textAnchor="middle" fontSize="10" fill="var(--text-secondary)">
        {n.sublabel ? formatVisualLabel(n.sublabel) : n.role ? formatVisualLabel(n.role) : formatVisualLabel(n.style)}
      </text>
    </g>
  );

  return (
    <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4 bg-canvas" data-testid="anatomy-2d-fallback">
      {webglNotice && (
        <div className="rounded border border-default bg-surface px-3 py-2 text-xs text-secondary">
          {webglNotice}
        </div>
      )}

      <div className="rounded border border-default bg-surface p-3">
        <svg
          viewBox={`0 0 800 ${diagramHeight}`}
          className="w-full h-auto"
          role="img"
          aria-label={`2D two-part twin anatomy schematic for ${scene.title}`}
        >
          <defs>
            <pattern id="m-hatch-pattern" width="6" height="6" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
              <rect width="6" height="6" fill="var(--status-review-bg)" />
              <line x1="0" y1="0" x2="0" y2="6" stroke="var(--status-review-text)" strokeWidth="1.5" />
            </pattern>
          </defs>

          <rect x="12" y="14" width="200" height={diagramHeight - 76} rx="6" fill="none" stroke="var(--border-default)" />
          <text x="112" y="32" textAnchor="middle" fontSize="11" fontWeight="600" fill="var(--text-secondary)">Part 1 · Physical Asset</text>

          <rect x="224" y="14" width="144" height={diagramHeight - 76} rx="6" fill="none" stroke="var(--border-default)" strokeDasharray="4 4" />
          <text x="296" y="32" textAnchor="middle" fontSize="11" fontWeight="600" fill="var(--text-secondary)">Sync Bridge</text>

          <rect x="380" y="14" width="408" height={diagramHeight - 76} rx="6" fill="none" stroke="var(--border-default)" />
          <text x="584" y="32" textAnchor="middle" fontSize="11" fontWeight="600" fill="var(--text-secondary)">Part 2 · Digital Twin (Edge &amp; Outer)</text>

          {scene.links.map((lk) => {
            const p1 = nodeCoords.get(lk.from);
            const p2 = nodeCoords.get(lk.to);
            if (!p1 || !p2) return null;
            const isSel = selectedTarget?.kind === 'link' && selectedTarget.id === lk.id;
            return (
              <g
                key={lk.id}
                tabIndex={0}
                role="button"
                aria-label={`Link: ${lk.label ?? lk.kind}`}
                onClick={() => onSelect({ kind: 'link', id: lk.id })}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect({ kind: 'link', id: lk.id }); } }}
                className="cursor-pointer"
              >
                <line
                  x1={p1.x}
                  y1={p1.y}
                  x2={p2.x}
                  y2={p2.y}
                  stroke={isSel ? 'var(--accent-primary)' : statusStroke(lk.status)}
                  strokeWidth={isSel ? 2.5 : 1.5}
                  strokeDasharray={lk.dashed ? '4 4' : undefined}
                />
              </g>
            );
          })}

          {physicalNodes.map((n, i) => renderNodeBox(n, 22, 52 + i * 54, 180, 44))}
          {bridgeNodes.map((n, i) => renderNodeBox(n, 234, 106 + i * 54, 124, 44))}
          {edgeDevices.map((n, i) => renderNodeBox(n, 395, 52 + i * 54, 200, 44))}
          {models.map((n, i) => renderNodeBox(n, 395, 52 + edgeDevices.length * 54 + i * 48, 200, 40))}
          {outerNodes.map((n, i) => renderNodeBox(n, 610, 52 + i * 54, 168, 44))}

          {scene.rings.map((ring, i) => {
            const cx = 74 + i * 126;
            const isSel = selectedTarget?.kind === 'ring' && selectedTarget.id === ring.id;
            return (
              <g
                key={ring.id}
                tabIndex={0}
                role="button"
                aria-label={`${formatDimensionLabel(ring.dimension)}: ${formatStatusLabel(ring.status)}`}
                onClick={() => onSelect({ kind: 'ring', id: ring.id })}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect({ kind: 'ring', id: ring.id }); } }}
                className="cursor-pointer"
              >
                <circle
                  cx={cx}
                  cy={ringsY}
                  r="13"
                  fill={statusFill(ring.status)}
                  stroke={isSel ? 'var(--accent-primary)' : statusStroke(ring.status)}
                  strokeWidth={isSel ? 2.5 : 1.75}
                  strokeDasharray={ring.status === 'N' ? '3 3' : undefined}
                />
                <text x={cx} y={ringsY + 4} textAnchor="middle" fontSize="10" fontWeight="600" fill="var(--text-primary)">
                  {ring.status}
                </text>
                <text x={cx} y={ringsY + 24} textAnchor="middle" fontSize="10" fill="var(--text-secondary)">
                  {formatDimensionLabel(ring.dimension).split(' ')[0]}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="rounded border border-default bg-surface overflow-hidden">
        <table className="w-full text-xs text-left" data-testid="anatomy-2d-table">
          <thead className="bg-subtle text-secondary border-b border-default">
            <tr>
              <th className="px-3 py-2 font-medium">Element</th>
              <th className="px-3 py-2 font-medium">Zone</th>
              <th className="px-3 py-2 font-medium">Type</th>
              <th className="px-3 py-2 font-medium">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-default)]">
            {scene.rings.map((ring) => (
              <tr key={ring.id} onClick={() => onSelect({ kind: 'ring', id: ring.id })} className="hover:bg-subtle cursor-pointer">
                <td className="px-3 py-1.5 font-medium text-primary">{formatDimensionLabel(ring.dimension)}</td>
                <td className="px-3 py-1.5 text-secondary">Digital twin</td>
                <td className="px-3 py-1.5 text-secondary">Vital ring</td>
                <td className="px-3 py-1.5">{formatStatusLabel(ring.status)}</td>
              </tr>
            ))}
            {scene.nodes.map((node) => (
              <tr key={node.id} onClick={() => onSelect({ kind: 'node', id: node.id })} className="hover:bg-subtle cursor-pointer">
                <td className="px-3 py-1.5 font-medium text-primary"><span data-identifier>{formatSceneNodeLabel(node)}</span></td>
                <td className="px-3 py-1.5 text-secondary">{formatVisualLabel(node.zone)}</td>
                <td className="px-3 py-1.5 text-secondary">{formatNodeKindLabel(node.kind)}</td>
                <td className="px-3 py-1.5">{formatStatusLabel(node.status)}</td>
              </tr>
            ))}
            {scene.links.map((link) => (
              <tr key={link.id} onClick={() => onSelect({ kind: 'link', id: link.id })} className="hover:bg-subtle cursor-pointer">
                <td className="px-3 py-1.5 font-medium text-primary"><span data-identifier>{link.label ?? formatVisualLabel(link.kind)}</span></td>
                <td className="px-3 py-1.5 text-secondary">{formatVisualLabel(link.zone)}</td>
                <td className="px-3 py-1.5 text-secondary">Connection</td>
                <td className="px-3 py-1.5">{formatStatusLabel(link.status)}</td>
              </tr>
            ))}
            {(scene.twinContext?.barriers ?? []).map((barrier) => (
              <tr key={barrier.id} onClick={() => onSelect({ kind: 'barrier', id: barrier.id })} className="hover:bg-subtle cursor-pointer">
                <td className="px-3 py-1.5 font-medium text-primary">{formatBarrierLabel(barrier.code)}</td>
                <td className="px-3 py-1.5 text-secondary">{formatVisualLabel(barrier.zone)}</td>
                <td className="px-3 py-1.5 text-secondary">Deployment barrier</td>
                <td className="px-3 py-1.5">Reported (R)</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
