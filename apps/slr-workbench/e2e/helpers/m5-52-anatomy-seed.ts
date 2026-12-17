import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { deriveCodingVariablesV2 } from '../../src/domain/coding/derive-v2';
import type { Stage4Payload } from '../../src/domain/coding/types';

function makeStudy1Payload(): Stage4Payload {
  return {
    evidence: [
      { id: 'ev1', quote: 'Real greenhouse testbed in operation.', location: 'Section 3.1' },
      { id: 'ev2', quote: 'Measured closed-loop cycle time was 12 ms on the Raspberry Pi 4.', location: 'Section 4.2, Table 3' },
      { id: 'ev3', quote: 'Peak RAM footprint stayed modest during runtime.', location: 'Section 4.3' },
    ],
    fields: {
      physical_twin_type: { codes: ['REAL'], evidence_ids: ['ev1'] },
      domain: { codes: ['AGRI_CEA'], evidence_ids: ['ev1'] },
      hardware_units: {
        status: 'CODED',
        items: [
          { unit_id: 'H1', model_verbatim: 'Raspberry Pi 4B', tier: 'SBC', role: 'TWIN_HOST', evidence_ids: ['ev2'] },
          { unit_id: 'H2', model_verbatim: 'DHT22 Sensor Node', tier: 'MCU', role: 'SENSING', evidence_ids: ['ev1'] },
        ],
      },
      models: {
        status: 'CODED',
        items: [{ name_verbatim: 'MPC Climate Controller', family: 'HYBRID', function: 'CONTROL', role: 'DEPLOYED', device_ref: 'H1', model_update: 'UPDATED_ON_EDGE', evidence_ids: ['ev2'] }],
      },
      topology: { codes: ['EDGE_ONLY'], evidence_ids: ['ev1'] },
      protocols: { status: 'CODED', items: [{ protocol_verbatim: 'MQTT', evidence_ids: ['ev1'] }] },
      actuation: { codes: ['AUTO'], evidence_ids: ['ev2'] },
      power_source: { codes: ['MAINS'], evidence_ids: ['ev1'] },
      test_setting: { codes: ['FIELD'], evidence_ids: ['ev1'] },
      trial_duration: { status: 'CODED', value: '14', unit: 'days', evidence_ids: ['ev1'] },
      data_model: { codes: ['TIME_SERIES'], evidence_ids: ['ev1'] },
      runtime_measurements: {
        status: 'CODED',
        items: [
          { dimension: 'LATENCY', metric_type: 'LAT_CYCLE', value: '12', unit: 'ms', statistic: 'MEAN', deployed: true, scope: 'DEVICE', measured_on: 'TARGET', phase: 'RUNTIME', device_ref: 'H1', location: 'Section 4.2, Table 3', evidence_ids: ['ev2'] },
          { dimension: 'MEMORY', metric_type: 'MEM_RAM_PEAK', value: '128', unit: 'MB', scope: 'SYSTEM_HOST', measured_on: 'HOST', phase: 'RUNTIME', device_ref: 'H1', location: 'Section 4.3', evidence_ids: ['ev3'] },
        ],
      },
    },
  };
}

function makeStudy2Payload(): Stage4Payload {
  return {
    evidence: [
      { id: 'ev1', quote: 'End-to-end loop latency ranged from 10 to 15 ms.', location: 'Section 5.1' },
    ],
    fields: {
      physical_twin_type: { codes: ['EMULATED'], evidence_ids: ['ev1'] },
      domain: { codes: ['ENERGY', 'MOBILITY'], evidence_ids: ['ev1'] },
      hardware_units: {
        status: 'CODED',
        items: [
          { unit_id: 'H1', model_verbatim: 'Jetson Orin Nano', tier: 'ACCEL', role: 'TWIN_HOST', evidence_ids: ['ev1'] },
          { unit_id: 'H2', model_verbatim: 'Fog Gateway', tier: 'EDGE_SERVER', role: 'GATEWAY', evidence_ids: ['ev1'] },
        ],
      },
      models: {
        status: 'CODED',
        items: [
          { name_verbatim: 'Battery SOH Predictor', family: 'NN_MLP', function: 'PROGNOSIS', role: 'DEPLOYED', device_ref: 'H1', evidence_ids: ['ev1'] },
          { name_verbatim: 'Unassigned Helper', family: 'CLASSICAL_ML', function: 'PERCEPTION', role: 'SUPPORTING', device_ref: '', evidence_ids: ['ev1'] },
          { name_verbatim: 'Baseline Linear', family: 'CLASSICAL_ML', function: 'FORECAST', role: 'BASELINE', device_ref: 'H1', evidence_ids: ['ev1'] },
        ],
      },
      topology: { codes: ['FOG_CENTRED'], evidence_ids: ['ev1'] },
      actuation: { codes: ['ADVISORY'], evidence_ids: ['ev1'] },
      runtime_measurements: {
        status: 'CODED',
        items: [
          { dimension: 'LATENCY', metric_type: 'LAT_E2E', value: '10-15', unit: 'ms', scope: 'DEVICE', measured_on: 'TARGET', phase: 'RUNTIME', device_ref: 'H1', location: 'Section 5.1', evidence_ids: ['ev1'] },
        ],
      },
    },
  };
}

function makeStudy3Payload(): Stage4Payload {
  return {
    evidence: [],
    fields: {
      physical_twin_type: { codes: ['NR'], evidence_ids: [] },
      domain: { codes: ['NR'], evidence_ids: [] },
      topology: { codes: ['NR'], evidence_ids: [] },
      actuation: { codes: ['NR'], evidence_ids: [] },
      hardware_units: { status: 'NR', items: [] },
      models: { status: 'NR', items: [] },
      runtime_measurements: { status: 'NR', items: [] },
    },
  };
}

export function seedM552AnatomyData(dbPath: string, projectName: string): void {
  const db = new Database(dbPath);
  try {
    const project = db.prepare('SELECT id FROM projects WHERE name = ?').get(projectName) as { id: string } | undefined;
    if (!project) throw new Error(`Project "${projectName}" not found.`);
    const projectId = project.id;

    const proto = db.prepare('SELECT id FROM protocol_versions WHERE project_id = ? ORDER BY version_number DESC LIMIT 1').get(projectId) as { id: string } | undefined;
    if (!proto) throw new Error(`Protocol not found for project "${projectName}".`);

    const codebookJson = fs.readFileSync(path.resolve(process.cwd(), 'docs/codebook_v2_draft.json'), 'utf8');
    db.prepare('UPDATE protocol_versions SET codebook_json = ? WHERE id = ?').run(codebookJson, proto.id);

    const records = db.prepare('SELECT id, doi FROM records WHERE project_id = ? ORDER BY title ASC').all(projectId) as Array<{ id: string; doi: string | null }>;
    if (records.length < 3) throw new Error(`Expected >= 3 records, found ${records.length}`);

    const now = new Date().toISOString();
    const payloads = [makeStudy1Payload(), makeStudy2Payload(), makeStudy3Payload()];

    const insertDecision = db.prepare(`
      INSERT INTO human_decisions (
        id, project_id, record_id, stage, mode, decision, primary_code,
        all_codes_json, qa_scores_json, qa_total, qa_band, rationale, created_at
      ) VALUES (?, ?, ?, ?, 'STANDARD', 'INCLUDE', NULL, '[]', ?, ?, ?, 'E2E seeded inclusion', ?)
    `);
    const insertFile = db.prepare(`
      INSERT INTO files (
        id, project_id, record_id, relative_path, file_name, file_sha256,
        size_bytes, page_count, matched_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, 1024, 6, 'MANUAL_UPLOAD', ?)
    `);
    const insertRetrieval = db.prepare(`
      INSERT INTO retrieval_events (
        id, project_id, record_id, status, source, not_retrieved_reason,
        file_id, detail_json, created_at
      ) VALUES (?, ?, ?, 'RETRIEVED', 'LOCAL_FOLDER', NULL, ?, '{}', ?)
    `);
    const insertCoding = db.prepare(`
      INSERT INTO coding_records (
        id, project_id, record_id, protocol_version_id, coder_type, coder_id,
        codebook_version, codebook_sha256, prompt_template_id, prompt_hash,
        payload_json, validation_json, derived_json, status, superseded_by, created_at
      ) VALUES (?, ?, ?, ?, 'HUMAN', 'e2e-researcher', '2.3.0', 'sha256', 'stage4_coding', 'hash', ?, '{"issues":[]}', ?, 'VALID', NULL, ?)
    `);

    const qaSeed: ReadonlyArray<{ total: number; band: 'HIGH' | 'MODERATE' | 'LOW' }> = [
      { total: 7.0, band: 'HIGH' },
      { total: 8.0, band: 'HIGH' },
      { total: 3.5, band: 'LOW' },
    ];
    db.transaction(() => {
      for (let i = 0; i < 3; i++) {
        const rec = records[i]!;
        const payload = payloads[i]!;
        const qa = qaSeed[i]!;
        const derived = deriveCodingVariablesV2(payload);
        insertDecision.run(crypto.randomUUID(), projectId, rec.id, 'STAGE_1', null, null, null, now);
        const fid = crypto.randomUUID();
        const sha = crypto.createHash('sha256').update(rec.id).digest('hex');
        insertFile.run(fid, projectId, rec.id, `files/${rec.id}.pdf`, `${rec.id}.pdf`, sha, now);
        insertRetrieval.run(crypto.randomUUID(), projectId, rec.id, fid, now);
        insertDecision.run(crypto.randomUUID(), projectId, rec.id, 'STAGE_2', null, null, null, now);
        insertDecision.run(crypto.randomUUID(), projectId, rec.id, 'STAGE_3', '{"QA1":1}', qa.total, qa.band, now);
        insertCoding.run(crypto.randomUUID(), projectId, rec.id, proto.id, JSON.stringify(payload), JSON.stringify(derived), now);
      }
    })();
  } finally {
    db.close();
  }
}
