'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { CodebookField, PortablePaperRecordV2 } from '@slr-magic/contracts';
import {
  compileTemplate3dScene,
  extractFieldTokens,
  renderTemplate2dFallbackSvg,
  type Scene3DNode,
  type VizTemplateSpec,
} from '@slr-magic/visual';
import { Button } from '@/ui/components/Button';
import { exportImageToPdf, exportSvgToPdf } from '@/ui/lib/client-pdf-export';
import { WorkbenchLink } from '@/ui/lib/workbench-mode';
import { themeTokens } from '@/ui/theme/tokens';
import { GenericScene3DCanvas, type GenericScene3DCanvasHandle } from './GenericScene3DCanvas';

interface MetricsPayload {
  readonly codebookId: string | null;
  readonly projectTitle?: string;
  readonly contractFields?: readonly CodebookField[];
  readonly portableRecords?: readonly PortablePaperRecordV2[];
}

const PALETTES: Record<string, { label: string; colors: string[] }> = {
  academic: { label: 'Academic', colors: ['#2563eb', '#0891b2', '#16a34a', '#d97706', '#dc2626', '#7c3aed'] },
  okabeIto: { label: 'Okabe-Ito (Colorblind Safe)', colors: ['#0072B2', '#E69F00', '#009E73', '#CC79A7', '#56B4E9', '#D55E00'] },
  tealSlate: { label: 'Teal & Slate', colors: ['#0f766e', '#0369a1', '#334155', '#0d9488', '#475569', '#0284c7'] },
};

function downloadText(name: string, content: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function GenericScene3DPanel({
  projectId,
  dark,
}: {
  readonly projectId: string;
  readonly dark: boolean;
}): React.ReactElement {
  const [payload, setPayload] = useState<MetricsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [renderMode, setRenderMode] = useState<'threejs' | 'svg'>('threejs');
  const [layout, setLayout] = useState<VizTemplateSpec['layout']>('grid_pillars');
  const [paletteKey, setPaletteKey] = useState('academic');
  const [axisFieldKey, setAxisFieldKey] = useState('');
  const [secondaryAxisFieldKey, setSecondaryAxisFieldKey] = useState('');
  const [colorFieldKey, setColorFieldKey] = useState('');
  const [sizeFieldKey, setSizeFieldKey] = useState('');
  const [selectedNode, setSelectedNode] = useState<Scene3DNode | null>(null);
  const canvasRef = useRef<GenericScene3DCanvasHandle>(null);

  useEffect(() => {
    let active = true;
    setPayload(null);
    setSelectedNode(null);
    setAxisFieldKey('');
    setSecondaryAxisFieldKey('');
    setColorFieldKey('');
    setSizeFieldKey('');
    setLoading(true);
    void fetch(`/api/projects/${encodeURIComponent(projectId)}/visual/codebook-metrics`)
      .then((r) => (r.ok ? r.json() : null))
      .then((json: MetricsPayload | null) => {
        if (!active || !json) return;
        setPayload(json);
        setAxisFieldKey(json.contractFields?.[0]?.key ?? '');
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [projectId]);

  const fields = useMemo(() => payload?.contractFields ?? [], [payload]);
  const records = useMemo(() => payload?.portableRecords ?? [], [payload]);
  const activeKey = fields.some((f) => f.key === axisFieldKey) ? axisFieldKey : (fields[0]?.key ?? '');
  const activeField = fields.find((f) => f.key === activeKey);
  const secondaryField = fields.find((f) => f.key === secondaryAxisFieldKey);

  const scene = useMemo(() => {
    if (!activeKey) return null;
    const palette = PALETTES[paletteKey]?.colors ?? PALETTES.academic!.colors;
    return compileTemplate3dScene(
      {
        templateId: 'slr-magic-projection',
        title: `${payload?.projectTitle ?? 'SLR'} — ${activeField?.label ?? activeKey}`,
        primaryAxisFieldKey: activeKey,
        ...(secondaryAxisFieldKey ? { secondaryAxisFieldKey } : {}),
        ...(colorFieldKey ? { colorFieldKey } : {}),
        ...(sizeFieldKey ? { sizeFieldKey } : {}),
        layout,
        palette,
      },
      [...records],
      [...fields],
    );
  }, [activeKey, activeField?.label, secondaryAxisFieldKey, colorFieldKey, sizeFieldKey, fields, layout, paletteKey, payload?.projectTitle, records]);

  const fallbackSvg = useMemo(() => (scene ? renderTemplate2dFallbackSvg(scene) : null), [scene]);
  const matchedRecords = useMemo(() => {
    if (!selectedNode || !activeField) return [];
    if (selectedNode.id.includes('|') && secondaryField) {
      const [pPart, sPart] = selectedNode.id.split('|');
      const pTok = pPart?.slice(activeField.key.length + 1) ?? '';
      const sTok = sPart?.slice(secondaryField.key.length + 1) ?? '';
      return records.filter(
        (r) => extractFieldTokens(r, activeField).includes(pTok) && extractFieldTokens(r, secondaryField).includes(sTok),
      );
    }
    return records.filter((r) => extractFieldTokens(r, activeField).includes(selectedNode.label));
  }, [selectedNode, activeField, secondaryField, records]);

  if (loading) {
    return <div className={`${themeTokens.classes.surfaceCard} text-xs text-secondary`}>Loading 3D projection...</div>;
  }
  if (!payload?.codebookId || fields.length === 0 || !scene) {
    return (
      <div className={`${themeTokens.classes.surfaceCard} text-xs text-secondary`}>
        Initialize a protocol codebook and code studies to render interactive 3D projections.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className={`${themeTokens.classes.surfaceCard} space-y-3`}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-default pb-2">
          <div>
            <h2 className="text-base font-semibold text-primary">Template-Driven 3D Scene Projection</h2>
            <p className="text-xs text-secondary">Interactive Three.js projection &amp; accessible 2D SVG fallback driven by your active codebook.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {fallbackSvg && (
              <Button type="button" size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={() => downloadText('scene3d.svg', fallbackSvg, 'image/svg+xml')}>
                Download 2D SVG
              </Button>
            )}
            {renderMode === 'threejs' && (
              <Button type="button" size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={() => {
                const url = canvasRef.current?.capturePng();
                if (!url) return;
                const a = document.createElement('a');
                a.href = url;
                a.download = 'scene3d.png';
                a.click();
              }}>Capture PNG</Button>
            )}
            <Button type="button" size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={() => {
              const png = renderMode === 'threejs' ? canvasRef.current?.capturePng() : null;
              const dims = canvasRef.current?.getDimensions();
              if (png) {
                void exportImageToPdf({
                  filename: 'scene3d.pdf',
                  dataUrl: png,
                  widthPx: dims?.width || 760,
                  heightPx: dims?.height || 420,
                });
              } else if (fallbackSvg) void exportSvgToPdf(fallbackSvg, { filename: 'scene3d.pdf' });
            }}>Export PDF</Button>
            <Button type="button" size="sm" variant="default" className="h-7 px-2.5 text-xs" onClick={() => downloadText('scene3d.json', JSON.stringify(scene, null, 2), 'application/json')}>
              Export Scene JSON
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <label className="flex flex-col gap-1">
            <span className="text-secondary font-medium">Render mode</span>
            <select value={renderMode} onChange={(e) => setRenderMode(e.target.value as 'threejs' | 'svg')} className="h-8 px-2 rounded border border-default bg-surface text-primary">
              <option value="threejs">Interactive 3D (Three.js)</option>
              <option value="svg">2D Vector Fallback (SVG)</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-secondary font-medium">Layout</span>
            <select value={layout} onChange={(e) => { setLayout(e.target.value as VizTemplateSpec['layout']); setSelectedNode(null); }} className="h-8 px-2 rounded border border-default bg-surface text-primary">
              <option value="grid_pillars">Grid Pillars</option>
              <option value="cluster_spheres">Cluster Spheres</option>
              <option value="temporal_ribbon">Temporal Ribbon</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-secondary font-medium">Primary axis field</span>
            <select value={activeKey} onChange={(e) => { setAxisFieldKey(e.target.value); setSelectedNode(null); }} className="h-8 px-2 rounded border border-default bg-surface text-primary">
              {fields.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-secondary font-medium">Color palette</span>
            <select value={paletteKey} onChange={(e) => setPaletteKey(e.target.value)} className="h-8 px-2 rounded border border-default bg-surface text-primary">
              {Object.entries(PALETTES).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-secondary font-medium">Secondary Z-axis</span>
            <select value={secondaryAxisFieldKey} onChange={(e) => { setSecondaryAxisFieldKey(e.target.value); setSelectedNode(null); }} className="h-8 px-2 rounded border border-default bg-surface text-primary">
              <option value="">None (Layout depth)</option>
              {fields.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-secondary font-medium">Color field</span>
            <select value={colorFieldKey} onChange={(e) => { setColorFieldKey(e.target.value); setSelectedNode(null); }} className="h-8 px-2 rounded border border-default bg-surface text-primary">
              <option value="">Default palette</option>
              {fields.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-secondary font-medium">Size field</span>
            <select value={sizeFieldKey} onChange={(e) => { setSizeFieldKey(e.target.value); setSelectedNode(null); }} className="h-8 px-2 rounded border border-default bg-surface text-primary">
              <option value="">Default tag share</option>
              {fields.filter((f) => f.type === 'number_with_unit').map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
            </select>
          </label>
        </div>

        {renderMode === 'threejs' ? (
          <GenericScene3DCanvas
            ref={canvasRef}
            scene={scene}
            dark={dark}
            selectedNodeId={selectedNode?.id}
            onSelectNode={setSelectedNode}
            onWebGLUnavailable={() => setRenderMode('svg')}
          />
        ) : fallbackSvg ? (
          <div className="p-3 rounded border border-default bg-white overflow-x-auto" dangerouslySetInnerHTML={{ __html: fallbackSvg }} />
        ) : null}

        <div className="flex flex-wrap gap-1.5 pt-1">
          {scene.nodes.map((node) => (
            <Button
              key={node.id}
              type="button"
              size="sm"
              variant={selectedNode?.id === node.id ? 'default' : 'outline'}
              className="h-7 px-2.5 text-xs gap-1.5"
              onClick={() => setSelectedNode(node)}
            >
              <span className="inline-block w-2 h-2 rounded-full" style={{ backgroundColor: node.color }} />
              <span>{node.label} ({node.paperCount})</span>
            </Button>
          ))}
        </div>
      </div>

      {selectedNode && (
        <div className={`${themeTokens.classes.surfaceCard} space-y-2 text-xs`}>
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-primary">
              Drill-Down: {selectedNode.label} ({matchedRecords.length} papers)
            </h3>
            <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setSelectedNode(null)}>Clear</Button>
          </div>
          {matchedRecords.length === 0 ? (
            <p className="text-secondary">No coded papers carry this tag.</p>
          ) : (
            <div className="divide-y divide-default/60">
              {matchedRecords.map((rec) => (
                <div key={rec.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono text-primary font-medium">{rec.id}</span>
                    <span className="text-secondary ml-2">{rec.title !== rec.id ? rec.title : ''}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <WorkbenchLink href={`/?screen=journey&record=${encodeURIComponent(rec.id)}`} className="text-accent hover:underline font-medium">
                      Record journey
                    </WorkbenchLink>
                    <WorkbenchLink href={`/?screen=coding&record=${encodeURIComponent(rec.id)}`} className="text-accent hover:underline font-medium">
                      Inspect Coding
                    </WorkbenchLink>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
