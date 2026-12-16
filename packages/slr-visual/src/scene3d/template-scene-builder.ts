import { z } from 'zod';
import type { CodebookField, PortablePaperRecordV2 } from '@slr-magic/contracts';
import { aggregateCodebookFieldMetrics } from '../metrics/codebook-metrics.js';

export const VizTemplateLayoutSchema = z.enum([
  'grid_pillars',
  'cluster_spheres',
  'temporal_ribbon',
]);

export const VizTemplateSpecSchema = z.object({
  templateId: z.string().min(1),
  title: z.string().min(1),
  primaryAxisFieldKey: z.string().min(1),
  secondaryAxisFieldKey: z.string().min(1).optional(),
  colorFieldKey: z.string().min(1).optional(),
  sizeFieldKey: z.string().min(1).optional(),
  layout: VizTemplateLayoutSchema.default('grid_pillars'),
  palette: z
    .array(z.string().min(1))
    .min(1)
    .default(['#2563eb', '#0891b2', '#16a34a', '#d97706', '#dc2626', '#7c3aed']),
});

export type VizTemplateSpec = z.infer<typeof VizTemplateSpecSchema>;

export interface Scene3DNode {
  id: string;
  label: string;
  x: number;
  y: number;
  z: number;
  height: number;
  radius: number;
  color: string;
  paperCount: number;
  sharePct: number;
}

export interface Compiled3DScene {
  templateId: string;
  title: string;
  layout: VizTemplateSpec['layout'];
  nodes: Scene3DNode[];
  axes: {
    xLabel: string;
    yLabel: string;
    zLabel: string;
  };
  generatedAt: string;
}

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

export function compileTemplate3dScene(
  rawSpec: VizTemplateSpec,
  records: PortablePaperRecordV2[],
  fields: CodebookField[],
): Compiled3DScene {
  const spec = VizTemplateSpecSchema.parse(rawSpec);
  const primaryField = fields.find((f) => f.key === spec.primaryAxisFieldKey);
  if (!primaryField) {
    throw new Error(`Unknown primaryAxisFieldKey: ${spec.primaryAxisFieldKey}`);
  }

  const summary = aggregateCodebookFieldMetrics(records, primaryField);
  const palette = spec.palette;
  const cols = Math.max(1, Math.ceil(Math.sqrt(Math.max(1, summary.metrics.length))));
  const maxPaperCount = Math.max(1, ...summary.metrics.map((m) => m.uniquePaperCount));

  const nodes: Scene3DNode[] = summary.metrics.map((metric, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const normalized = metric.uniquePaperCount / maxPaperCount;
    const height = Number((0.6 + normalized * 4.4).toFixed(2));
    const radius = Math.max(0.35, Number((0.35 + metric.tagSharePct / 100).toFixed(2)));

    let x = (col - (cols - 1) / 2) * 2.4;
    let z = row * 2.4;
    if (spec.layout === 'cluster_spheres') {
      const angle = (idx / Math.max(1, summary.metrics.length)) * Math.PI * 2;
      const ring = 2.5 + (idx % 2) * 1.4;
      x = Number((Math.cos(angle) * ring).toFixed(3));
      z = Number((Math.sin(angle) * ring).toFixed(3));
    } else if (spec.layout === 'temporal_ribbon') {
      x = Number((idx * 2.0).toFixed(3));
      z = Number((Math.sin(idx * 0.6) * 2.2).toFixed(3));
    }

    return {
      id: `${primaryField.key}:${metric.token}`,
      label: metric.token,
      x: Number(x.toFixed(3)),
      y: Number((height / 2).toFixed(3)),
      z: Number(z.toFixed(3)),
      height,
      radius,
      color: palette[idx % palette.length] ?? '#2563eb',
      paperCount: metric.uniquePaperCount,
      sharePct: metric.tagSharePct,
    };
  });

  return {
    templateId: spec.templateId,
    title: spec.title,
    layout: spec.layout,
    nodes,
    axes: {
      xLabel: primaryField.label,
      yLabel: 'Unique Paper Count',
      zLabel: spec.secondaryAxisFieldKey ?? 'Layout Depth',
    },
    generatedAt: new Date().toISOString(),
  };
}

export function renderTemplate2dFallbackSvg(scene: Compiled3DScene): string {
  const width = 760;
  const height = 420;
  const padX = 56;
  const baseY = 340;
  const maxPapers = Math.max(1, ...scene.nodes.map((n) => n.paperCount));
  const barWidth = Math.max(24, Math.min(64, Math.floor((width - padX * 2) / Math.max(1, scene.nodes.length)) - 10));

  const bars = scene.nodes
    .slice(0, 12)
    .map((node, idx) => {
      const barH = Math.max(18, Math.round((node.paperCount / maxPapers) * 220));
      const x = padX + idx * (barWidth + 10);
      const y = baseY - barH;
      return [
        `<rect x="${x}" y="${y}" width="${barWidth}" height="${barH}" rx="4" fill="${escapeXml(node.color)}" opacity="0.9" />`,
        `<text x="${x + barWidth / 2}" y="${y - 6}" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="11" fill="#0f172a">${node.paperCount}</text>`,
        `<text x="${x + barWidth / 2}" y="${baseY + 18}" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="10" fill="#334155">${escapeXml(node.label.slice(0, 12))}</text>`,
      ].join('\n  ');
    })
    .join('\n  ');

  const heading = scene.title.length > 48 ? `${scene.title.slice(0, 47)}…` : scene.title;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
  <rect width="${width}" height="${height}" fill="#f8fafc" />
  <text x="24" y="32" font-family="Inter, Arial, sans-serif" font-size="16" font-weight="700" fill="#0f172a">${escapeXml(heading)} (2D Projection Fallback)</text>
  <text x="24" y="52" font-family="Inter, Arial, sans-serif" font-size="11" fill="#475569">Layout: ${escapeXml(scene.layout)} | Axis: ${escapeXml(scene.axes.xLabel)} | Nodes: ${scene.nodes.length}</text>
  <line x1="${padX - 8}" y1="${baseY}" x2="${width - 24}" y2="${baseY}" stroke="#94a3b8" stroke-width="1.5" />
  ${bars}
</svg>`;
}
