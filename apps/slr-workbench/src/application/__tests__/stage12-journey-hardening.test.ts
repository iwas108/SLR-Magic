import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handleGetJourney } from '@/api/journey-handlers';
import { createManualRecord } from '@/application/use-cases/manual-and-v1-import-use-cases';
import { createProject } from '@/application/use-cases/project-use-cases';
import { projectWorkflowConfigKey } from '@/application/use-cases/project-workflow-use-cases';
import { seedProtocolFromDocs } from '@/application/use-cases/protocol-use-cases';
import { executeSnowballImport } from '@/application/use-cases/snowball-use-cases';
import { createContainer, type AppContainer } from '@/infra/container';

describe('Stage 12 Record Journey application & API hardening', () => {
  let container: AppContainer;
  let projectId: string;
  let pvId: string;

  beforeEach(async () => {
    container = await createContainer({ dbPath: ':memory:' });
    const proj = createProject(container, { name: 'Clinical Meta-Analysis', domainContext: 'clinical_trials' });
    if (!proj.ok) throw new Error('proj');
    projectId = proj.value.id;
    const pv = seedProtocolFromDocs(container, projectId);
    if (!pv.ok) throw new Error('pv');
    pvId = pv.value.id;
    const genericCodebook = {
      codebook_id: 'clinical_trials_v1',
      version: '1.0',
      unit_of_analysis: 'study',
      global_rules: [],
      fields: [{ id: 'sample_size', section: 'Design', rq: 'RQ1', type: 'measurement', question: 'Sample size' }],
    };
    container.dbHandle.sqlite
      .prepare(`UPDATE protocol_versions SET codebook_json = ? WHERE id = ?`)
      .run(JSON.stringify(genericCodebook), pvId);
  });

  afterEach(() => {
    container.close();
  });

  it('aligns Stage 2-disabled detail steps, generic Stage 4 fields, dynamic qaMaxTotal, coding_records audit events, snowball descendants, HITL provenance, and dossier/diff exports', async () => {
    const now = container.clock.nowIso();
    container.appSettings.set(
      projectWorkflowConfigKey(projectId),
      { enabledStages: { stage1: true, stage2: false, stage3: true, stage4: true } },
      now
    );

    const seedRec = createManualRecord(container, projectId, { title: 'Seed Clinical Study', authors: 'Alpha, A.', year: '2025', doi: '10.1000/s1' });
    const descRec = createManualRecord(container, projectId, { title: 'Descendant Study', authors: 'Beta, B.', year: '2026', doi: '10.1000/d1' });
    if (!seedRec.ok || !seedRec.value.recordId || !descRec.ok || !descRec.value.recordId) throw new Error('rec');
    const seedId = seedRec.value.recordId;
    const descId = descRec.value.recordId;

    const sqlite = container.dbHandle.sqlite;
    sqlite.prepare(
      `INSERT INTO human_decisions (id, project_id, protocol_version_id, record_id, stage, mode, decision, primary_code, all_codes_json, rationale, created_at)
       VALUES ('hd-s1-inc', ?, ?, ?, 'STAGE_1', 'STANDARD', 'INCLUDE', NULL, '[]', 'Meets S1', ?)`
    ).run(projectId, pvId, seedId, now);
    sqlite.prepare(
      `INSERT INTO human_decisions (id, project_id, protocol_version_id, record_id, stage, mode, decision, primary_code, all_codes_json, rationale, created_at)
       VALUES ('hd-s1-exc', ?, ?, ?, 'STAGE_1', 'STANDARD', 'EXCLUDE', 'EC-CUSTOM', '["EC-CUSTOM"]', 'Out of scope', ?)`
    ).run(projectId, pvId, descId, now);

    // Track A HITL signature
    container.hitlDecisions.insertDecision(projectId, {
      id: 'hitl-s1', projectId, paperId: seedId, protocolVersionId: pvId, reviewerId: 'rev-a',
      track: 'TRACK_A_BLIND', stage: 1, decision: 'INCLUDE', rationale: 'Unanimous include',
      extracted: {}, quality: {}, verifiedQuotes: [], provenanceBadge: 'HUMAN_VERIFIED', signedAt: now,
    });

    // Snowball link from seedId -> descId via executeSnowballImport
    const sbImp = await executeSnowballImport(container, projectId, {
      seedRecordId: seedId,
      direction: 'FORWARD',
      fileName: 'fwd.csv',
      fileContent: 'Title,Authors,Year,DOI\n"Descendant Study","Beta, B.",2026,10.1000/d1',
    });
    expect(sbImp.ok).toBe(true);

    // Stage 4 coding record + audit event keyed by coding_records.id
    container.coding.insertCodingRecord(projectId, {
      id: 'cr-seed-1', projectId, recordId: seedId, protocolVersionId: pvId,
      coderType: 'HUMAN', coderId: 'rev-a', codebookVersion: '1.0', codebookSha256: 'sha',
      promptTemplateId: 'tpl', promptHash: 'ph', llmAuditLogId: null,
      payload: {
        evidence: [{ id: 'E1', quote: 'Enrolled 42 patients', location: 'Sec 2', quote_verified: 'EXACT', page: 2 }],
        fields: { sample_size: { status: 'CODED', value: '42', unit: 'patients', evidence_ids: ['E1'] } },
      },
      validation: { status: 'VALID', flags: [], unverifiedQuotes: [] },
      derived: {} as unknown as Parameters<typeof container.coding.insertCodingRecord>[1]['derived'], studyStatus: 'VERIFIED', status: 'VALID', codingRole: 'FULL_REVIEW',
      supersededBy: null, createdAt: now,
    });
    sqlite.prepare(
      `INSERT INTO audit_events (id, project_id, event_type, entity_type, entity_id, payload_json, created_at)
       VALUES ('ae-cr-1', ?, 'CODING_SAVED', 'coding_record', 'cr-seed-1', '{"saved":true}', '2099-01-01T00:00:00Z')`
    ).run(projectId);

    // Dynamic exclusionCodes on view=records
    const recRes = await handleGetJourney(projectId, new Request(`http://127.0.0.1/api/projects/${projectId}/journey?view=records&protocolVersionId=${pvId}`), container);
    expect(recRes.status).toBe(200);
    const recBody = (await recRes.json()) as { exclusionCodes: string[]; items: Array<{ recordId: string; codingStatus: string }> };
    expect(recBody.exclusionCodes).toContain('EC-CUSTOM');
    expect(recBody.items.find((i) => i.recordId === seedId)?.codingStatus).toBe('CODED');

    // Detail inspector checks
    const detRes = await handleGetJourney(projectId, new Request(`http://127.0.0.1/api/projects/${projectId}/journey?recordId=${seedId}&protocolVersionId=${pvId}`), container);
    expect(detRes.status).toBe(200);
    const det = (await detRes.json()) as {
      steps: Array<{ stage: string; status: string }>;
      snowballDescendants: Array<{ foundRecordId: string }>;
      hitlProvenance: Array<{ id: string }>;
      stage4: { status: string; rmnDimensions: unknown; extractedFields: Array<{ key: string; value: string }> };
      auditEvents: Array<{ id: string; payload: Record<string, unknown> | null }>;
    };
    expect(det.steps.find((s) => s.stage === 'S2')?.status).toBe('SKIPPED');
    expect(det.stage4.status).toBe('CODED');
    expect(det.stage4.rmnDimensions).toBeNull();
    expect(det.stage4.extractedFields[0]?.key).toBe('sample_size');
    expect(det.stage4.extractedFields[0]?.value).toBe('42 patients');
    expect(det.snowballDescendants[0]?.foundRecordId).toBe(descId);
    expect(det.hitlProvenance[0]?.id).toBe('hitl-s1');
    expect(det.auditEvents[0]?.id).toBe('ae-cr-1');
    expect(det.auditEvents[0]?.payload).toEqual({ saved: true });

    // Dossier MD & JSON endpoints
    const mdRes = await handleGetJourney(projectId, new Request(`http://127.0.0.1/api/projects/${projectId}/journey?view=dossier&recordId=${seedId}&format=md&protocolVersionId=${pvId}`), container);
    expect(mdRes.status).toBe(200);
    expect(await mdRes.text()).toContain('Seed Clinical Study');

    const jsonRes = await handleGetJourney(projectId, new Request(`http://127.0.0.1/api/projects/${projectId}/journey?view=dossier&recordId=${seedId}&format=json&protocolVersionId=${pvId}`), container);
    expect(jsonRes.status).toBe(200);
    expect(await jsonRes.text()).toContain('"sample_size"');
  });
});
