import fs from 'node:fs';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handleGetReplicationBundleZip } from '@/api/reporting-bundle-zip-handler';
import { handleExportReport } from '@/api/reporting-handlers';
import { deriveCodingVariables, RUNTIME_DIMENSIONS_V2, V2_METRIC_TYPES } from '@/domain/coding/derive';
import { extractSchemaItemAndMeasurementSubfields } from '@/domain/coding/exports-columns';
import type { Stage4Payload } from '@/domain/coding/types';
import type { CodebookDef } from '@/domain/coding/validate';
import { generateStage4ResponseSchema } from '@/domain/protocol/codebook-renderer';
import type { Codebook } from '@/domain/protocol/codebook-types';
import { countCsvDataRows } from '@/domain/reporting/additional-exports';
import type { ReplicationManifest } from '@/domain/reporting/types';
import type { AppContainer } from '@/infra/container';
import { createContainer } from '@/infra/container';
import { getReportExportCounts } from '../use-cases/reporting-export-counts-use-case';
import { getPrismaFlowDiagram } from '../use-cases/reporting-use-cases';
import { seedM551bParityProject } from './helpers/m5-51b-parity-seed';

function resolveRepoRoot(): string {
  const cwd = process.cwd();
  return fs.existsSync(path.join(cwd, 'docs')) ? cwd : path.resolve(cwd, '..');
}

function parseCsvRows(csv: string): Array<Record<string, string>> {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < csv.length; i++) {
    const ch = csv[i]!;
    if (ch === '"') {
      if (inQuotes && csv[i + 1] === '"') {
        cell += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (!inQuotes && ch === ',') {
      currentRow.push(cell);
      cell = '';
      continue;
    }
    if (!inQuotes && (ch === '\n' || ch === '\r')) {
      if (ch === '\r' && csv[i + 1] === '\n') i++;
      currentRow.push(cell);
      if (currentRow.some((c) => c.length > 0)) rows.push(currentRow);
      currentRow = [];
      cell = '';
      continue;
    }
    cell += ch;
  }
  currentRow.push(cell);
  if (currentRow.some((c) => c.length > 0)) rows.push(currentRow);
  if (rows.length === 0) return [];
  const headers = rows[0]!;
  return rows.slice(1).map((cells) => {
    const row: Record<string, string> = {};
    headers.forEach((h, idx) => {
      row[h] = cells[idx] ?? '';
    });
    return row;
  });
}

describe('M5.54 Application Integration — Stage 4 Item Exports & Bundle Parity', () => {
  let container: AppContainer;
  const projectId = 'proj-m5-54';
  let pv2Id = '';

  beforeEach(async () => {
    container = await createContainer({ dbPath: ':memory:' });
    const seeded = seedM551bParityProject(container, projectId);
    pv2Id = seeded.pv2Id;
  });

  afterEach(() => {
    container.close();
  });

  it('exports complete v2.3.0 subfields, trial_duration, rmn_item parity, and matches bundle/counts/PRISMA', async () => {
    const repoRoot = resolveRepoRoot();
    const codebook230 = JSON.parse(
      fs.readFileSync(path.join(repoRoot, 'docs/test_candidates/codebook_v2_3_0_test.json'), 'utf8')
    ) as Codebook & CodebookDef;
    const schema230 = generateStage4ResponseSchema(codebook230);
    const pvInverter = JSON.parse(
      fs.readFileSync(
        path.join(repoRoot, 'src/application/__tests__/fixtures/stage4-import-pv-inverter.json'),
        'utf8'
      )
    ) as Stage4Payload;

    const sqlite = container.dbHandle.sqlite;
    // Upgrade pv2Id to codebook 2.3.0 + matching stage4 schema
    const pvRow = sqlite.prepare(`SELECT schemas_json FROM protocol_versions WHERE id = ?`).get(pv2Id) as { schemas_json: string };
    const schemasObj = JSON.parse(pvRow.schemas_json) as Record<string, unknown>;
    schemasObj.stage4 = schema230;
    sqlite
      .prepare(`UPDATE protocol_versions SET codebook_json = ?, schemas_json = ? WHERE id = ?`)
      .run(JSON.stringify(codebook230), JSON.stringify(schemasObj), pv2Id);

    // Replace db-1 coding with full v2.3.0 PV-inverter payload + trial_duration + UPPER_BOUND
    const enrichedPayload: Stage4Payload = {
      ...pvInverter,
      evidence: [
        ...(pvInverter.evidence ?? []),
        { id: 'E99', quote: 'Continuous 48 h laboratory test.', location: 'Section VI-B', quote_verified: 'EXACT' },
      ],
      fields: {
        ...pvInverter.fields,
        trial_duration: {
          status: 'CODED',
          value: '48',
          unit: 'h',
          single_run: false,
          location: 'Section VI-B',
          evidence_ids: ['E99'],
        },
      },
    };
    const derived = deriveCodingVariables(enrichedPayload, codebook230);
    const otherRows = sqlite
      .prepare(`SELECT id, payload_json FROM coding_records WHERE project_id = ? AND record_id != 'db-1'`)
      .all(projectId) as Array<{ id: string; payload_json: string }>;
    for (const row of otherRows) {
      const p = JSON.parse(row.payload_json) as Stage4Payload;
      const d = deriveCodingVariables(p, codebook230);
      sqlite
        .prepare(`UPDATE coding_records SET protocol_version_id = ?, codebook_version = '2.3.0', derived_json = ? WHERE id = ?`)
        .run(pv2Id, JSON.stringify(d), row.id);
    }
    sqlite
      .prepare(`UPDATE coding_records SET protocol_version_id = ?, codebook_version = '2.3.0', payload_json = ?, derived_json = ? WHERE project_id = ? AND record_id = 'db-1'`)
      .run(pv2Id, JSON.stringify(enrichedPayload), JSON.stringify(derived), projectId);

    const prismaBefore = getPrismaFlowDiagram(container, projectId, pv2Id);
    expect(prismaBefore.ok).toBe(true);

    const countsRes = getReportExportCounts(container, projectId, pv2Id);
    expect(countsRes.ok).toBe(true);
    if (!countsRes.ok) return;

    const [wideRes, longRes, suppRes, rmnRes] = await Promise.all([
      handleExportReport(projectId, new Request(`http://127.0.0.1/api/projects/${projectId}/reports/export?type=coding_wide&protocolVersionId=${pv2Id}`), container),
      handleExportReport(projectId, new Request(`http://127.0.0.1/api/projects/${projectId}/reports/export?type=coding_long&protocolVersionId=${pv2Id}`), container),
      handleExportReport(projectId, new Request(`http://127.0.0.1/api/projects/${projectId}/reports/export?type=evidence_supplement&protocolVersionId=${pv2Id}`), container),
      handleExportReport(projectId, new Request(`http://127.0.0.1/api/projects/${projectId}/reports/export?type=rmn_synthesis&protocolVersionId=${pv2Id}`), container),
    ]);

    const wideCsv = await wideRes.text();
    const longCsv = await longRes.text();
    const suppCsv = await suppRes.text();
    const rmnCsv = await rmnRes.text();

    expect(countCsvDataRows(wideCsv)).toBe(countsRes.value.items.coding?.count);
    expect(countCsvDataRows(longCsv)).toBe(countsRes.value.items.coding_long?.count);
    expect(countCsvDataRows(suppCsv)).toBe(countsRes.value.items.evidence_supplement?.count);
    expect(countCsvDataRows(rmnCsv)).toBe(countsRes.value.items.rmn_table?.count);

    // Stream ZIP and verify schema vs coding_long.csv parity inside the bundle
    const zipRes = await handleGetReplicationBundleZip(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/reports/bundle/zip?protocolVersionId=${pv2Id}`),
      container
    );
    expect(zipRes.status).toBe(200);
    const entries = unzipSync(new Uint8Array(await zipRes.arrayBuffer()));
    const dec = new TextDecoder();
    const zipLongCsv = dec.decode(entries['coding_long.csv']);
    const zipWideCsv = dec.decode(entries['coding_wide.csv']);
    const zipRmnCsv = dec.decode(entries['rmn_synthesis.csv']);
    const zipSchema = JSON.parse(dec.decode(entries['protocol/stage4_schema.json'])) as Record<string, unknown>;
    const manifest = JSON.parse(dec.decode(entries['replication_manifest.json'])) as ReplicationManifest;

    const longHeaders = new Set(zipLongCsv.split('\n')[0]!.split(','));
    const schemaSubfields = extractSchemaItemAndMeasurementSubfields(zipSchema);
    for (const [fid, sfs] of Object.entries(schemaSubfields)) {
      for (const sf of sfs) {
        expect(longHeaders.has(sf), `ZIP schema ${fid}.${sf} missing in coding_long.csv`).toBe(true);
      }
    }

    expect(manifest.files.find((f) => f.path === 'coding_long.csv')?.count).toBe(countCsvDataRows(zipLongCsv));
    expect(manifest.files.find((f) => f.path === 'coding_wide.csv')?.count).toBe(countCsvDataRows(zipWideCsv));

    // Reconcile rmn_item in coding_long.csv with coding_wide.csv status_* and rmn_synthesis.csv Status_*
    const longRows = parseCsvRows(zipLongCsv);
    const wideRows = parseCsvRows(zipWideCsv);
    const rmnRows = parseCsvRows(zipRmnCsv);

    for (const wide of wideRows) {
      const rmnRow = rmnRows.find((r) => r.Record_ID === wide.paper_id)!;
      expect(rmnRow).toBeDefined();
      const rtRows = longRows.filter((r) => r.paper_id === wide.paper_id && r.field_id === 'runtime_measurements' && r.item_index !== '0');
      for (const dim of RUNTIME_DIMENSIONS_V2) {
        const matching = rtRows.filter((r) => r.dimension === dim);
        const expected = matching.length === 0 ? 'N' : matching.some((r) => r.rmn_item === 'R') ? 'R' : 'M';
        expect(wide[`status_${dim}`]).toBe(expected);
        const rmnColMap: Record<string, string> = {
          LATENCY: 'Status_Latency',
          MEMORY: 'Status_Memory',
          ENERGY: 'Status_Energy',
          THERMAL: 'Status_Thermal',
          NETWORK: 'Status_Network',
          COMPUTE_UTIL: 'Status_Compute_Util',
        };
        expect(rmnRow[rmnColMap[dim]!]).toBe(expected);
      }
      for (const mt of V2_METRIC_TYPES) {
        const matching = rtRows.filter((r) => r.metric_type === mt);
        const expected = matching.length === 0 ? 'N' : matching.some((r) => r.rmn_item === 'R') ? 'R' : 'M';
        expect(wide[`status_${mt}`]).toBe(expected);
      }
    }

    expect(wideRows.find((r) => r.paper_id === 'db-1')?.trial_duration_value).toBe('48');
    expect(suppCsv).toContain('Continuous 48 h laboratory test.');
  });
});
