import { assertReplicationBundleChunkSecurity } from './bundle-security';

export { assertReplicationBundleChunkSecurity };

export interface ReplicationReadmeParams {
  readonly projectName: string;
  readonly projectId: string;
  readonly exportTimestamp: string;
  readonly protocolVersion: string;
  readonly protocolSha256: string;
  readonly stageProtocolVersions?: {
    readonly stage1?: string;
    readonly stage2?: string;
    readonly stage3?: string;
    readonly stage4?: string;
  };
  readonly blindLock?: {
    readonly active: boolean;
    readonly withheldRecordCount: number;
  };
  readonly filePaths: ReadonlyArray<string>;
}

export function generateReplicationBundleReadme(params: ReplicationReadmeParams): string {
  const stageLine = params.stageProtocolVersions
    ? [
        params.stageProtocolVersions.stage1 ? `Stage 1: v${params.stageProtocolVersions.stage1}` : null,
        params.stageProtocolVersions.stage2 ? `Stage 2: v${params.stageProtocolVersions.stage2}` : null,
        params.stageProtocolVersions.stage3 ? `Stage 3: v${params.stageProtocolVersions.stage3}` : null,
        params.stageProtocolVersions.stage4 ? `Stage 4: v${params.stageProtocolVersions.stage4}` : null,
      ]
        .filter(Boolean)
        .join(' | ')
    : '';

  const blindSection =
    params.blindLock && params.blindLock.active
      ? [
          '## D38 Blind-Lock Disclosure',
          `- Blind lock is **ACTIVE** (${params.blindLock.withheldRecordCount} record(s) withheld from Stage 4 exports, RMN synthesis, and evidence quotes).`,
          '- Companion `included_studies.csv` marks withheld records as `BLIND_LOCKED`.',
          '',
        ]
      : [
          '## D38 Blind-Lock Disclosure',
          '- Blind lock is inactive; all Stage 4 codings and evidence quotes are included.',
          '',
        ];

  return [
    `# SLR Replication Bundle — ${params.projectName}`,
    '',
    `- **Project ID:** \`${params.projectId}\``,
    `- **Exported at (UTC):** \`${params.exportTimestamp}\``,
    `- **Active Protocol:** \`v${params.protocolVersion}\` (SHA-256: \`${params.protocolSha256}\`)`,
    ...(stageLine ? [`- **Stage Protocol Lineage:** ${stageLine}`] : []),
    '',
    ...blindSection,
    '## Contents',
    '- **PRISMA & Flow:** `prisma_2020_flow.svg`, `prisma_2020_flow.pdf`, `prisma_counts.csv`, `prisma_counts.json`',
    '- **Identification & Screening:** `search_and_import_log.csv`, `deduplication_log.csv`, `stage1_decisions.csv`, `stage2_decisions.csv`, `screening_long.csv`, `retrieval_log.csv`, `fulltext_exclusions.csv`, `included_studies.csv`',
    '- **Quality & Stage 4 Extraction:** `quality_appraisal.csv`, `coding_wide.csv`, `coding_long.csv`, `evidence_supplement.csv`, `evidence_quotes.csv`, `rmn_synthesis.csv`',
    '- **Validation & Methods:** `validation_results.csv`, `stage4_pilot_agreement.csv`, `d38_independent_core_agreement.csv`, `d38_independent_core_summary.csv`, `methods_log.json`, `decisions_log.md`, `decisions_log_as_recorded.md`',
    '- **Protocol Snapshot:** `protocol_v*.json`, `protocol/*` (prompts, JSON schemas, rendered codebook, codebook JSON, and `protocol_hashes.json`)',
    '- **Integrity Manifest:** `replication_manifest.json` (per-file counts, units, SHA-256 digests, and byte sizes)',
    '- _Note: The local read-only verification pack (`exports/verification_<date>/`) is excluded from this public archive._',
    '',
    `## Included Files (${params.filePaths.length})`,
    ...params.filePaths.map((p) => `- \`${p}\``),
    '',
    '## Verifying File Integrity (SHA-256)',
    '```powershell',
    '# PowerShell: verify any file against replication_manifest.json',
    'Get-FileHash -Algorithm SHA256 .\\screening_long.csv',
    '```',
    '```bash',
    '# Linux / macOS: check a file digest',
    'sha256sum screening_long.csv',
    '```',
    '```python',
    'import hashlib, json',
    'manifest = json.load(open("replication_manifest.json", encoding="utf-8"))',
    'for f in manifest["files"]:',
    '    digest = hashlib.sha256(open(f["path"], "rb").read()).hexdigest()',
    '    assert digest == f["sha256"], f"Mismatch: {f[\'path\']}"',
    'print(f"Verified {len(manifest[\'files\'])} files OK")',
    '```',
    '',
  ].join('\n');
}
