export interface CitationCffInput {
  readonly title: string;
  readonly version: string;
  readonly dateReleased: string;
  readonly abstract?: string;
  readonly keywords?: readonly string[];
}

export function generateCitationCff(input: CitationCffInput): string {
  const safeTitle = input.title.replaceAll('"', '\\"');
  const lines = [
    'cff-version: 1.2.0',
    'message: "If you use this systematic review replication package, please cite it using these metadata."',
    `title: "${safeTitle}"`,
    'type: dataset',
    `version: "${input.version}"`,
    `date-released: "${input.dateReleased.slice(0, 10)}"`,
    'license: CC-BY-4.0',
  ];
  if (input.abstract?.trim()) {
    lines.push(`abstract: "${input.abstract.trim().replaceAll('"', '\\"')}"`);
  }
  if (input.keywords && input.keywords.length > 0) {
    lines.push('keywords:');
    for (const kw of input.keywords) {
      if (kw.trim()) lines.push(`  - "${kw.trim().replaceAll('"', '\\"')}"`);
    }
  }
  return `${lines.join('\n')}\n`;
}

export interface DataPackageResourceInput {
  readonly path: string;
  readonly sha256: string;
  readonly bytes: number;
}

function inferMediaType(filePath: string): { format: string; mediatype: string } {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.csv')) return { format: 'csv', mediatype: 'text/csv' };
  if (lower.endsWith('.json')) return { format: 'json', mediatype: 'application/json' };
  if (lower.endsWith('.svg')) return { format: 'svg', mediatype: 'image/svg+xml' };
  if (lower.endsWith('.pdf')) return { format: 'pdf', mediatype: 'application/pdf' };
  if (lower.endsWith('.md')) return { format: 'md', mediatype: 'text/markdown' };
  if (lower.endsWith('.ris')) return { format: 'ris', mediatype: 'application/x-research-info-systems' };
  return { format: 'txt', mediatype: 'text/plain' };
}

export function generateFrictionlessDataPackageJson(input: {
  readonly name: string;
  readonly title: string;
  readonly version: string;
  readonly createdAt: string;
  readonly resources: readonly DataPackageResourceInput[];
}): string {
  const pkg = {
    profile: 'tabular-data-package',
    name: input.name.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'slr-replication-bundle',
    title: input.title,
    version: input.version,
    created: input.createdAt,
    licenses: [{ name: 'CC-BY-4.0', title: 'Creative Commons Attribution 4.0' }],
    resources: input.resources.map((r) => {
      const { format, mediatype } = inferMediaType(r.path);
      return {
        name: r.path.replace(/[^a-zA-Z0-9._-]+/g, '_'),
        path: r.path,
        format,
        mediatype,
        bytes: r.bytes,
        hash: `sha256:${r.sha256}`,
      };
    }),
  };
  return JSON.stringify(pkg, null, 2);
}
