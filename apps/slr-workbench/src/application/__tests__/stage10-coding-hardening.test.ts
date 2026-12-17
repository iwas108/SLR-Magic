import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handleGetCodingWorkbench, handlePostCodingAction } from '@/api/coding-handlers';
import { exportCodingAgreement } from '@/application/use-cases/coding-amendment-use-cases';
import { applyHumanCodingExactMappings } from '@/application/use-cases/coding-human-migration-use-cases';
import { CodingUseCases } from '@/application/use-cases/coding-use-cases';
import { createManualRecord } from '@/application/use-cases/manual-and-v1-import-use-cases';
import { createProject } from '@/application/use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '@/application/use-cases/protocol-use-cases';
import type { Stage4Payload } from '@/domain/coding/types';
import { createContainer, type AppContainer } from '@/infra/container';

describe('Stage 10 coding application hardening', () => {
  let container: AppContainer;
  let pdfDir: string;
  let prevPdfRoot: string | undefined;
  let projectId: string;
  let pvId: string;
  let recordId: string;

  beforeEach(async () => {
    prevPdfRoot = process.env.SLR_PDF_ROOT;
    pdfDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-s10-'));
    fs.mkdirSync(path.join(pdfDir, 'pdfs'), { recursive: true });
    fs.writeFileSync(path.join(pdfDir, 'pdfs', 'p.pdf'), '%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');
    process.env.SLR_PDF_ROOT = pdfDir;
    container = await createContainer({ dbPath: ':memory:' });
    const proj = createProject(container, { name: 'Stage 10 Clinical', domainContext: 'clinical_trials' });
    if (!proj.ok) throw new Error('proj');
    projectId = proj.value.id;
    const seeded = seedProtocolFromDocs(container, projectId);
    if (!seeded.ok) throw new Error('seed');
    pvId = seeded.value.id;
    container.dbHandle.sqlite
      .prepare('UPDATE protocol_versions SET codebook_json = ?, consistency_rules_json = ? WHERE id = ?')
      .run(
        JSON.stringify({
          codebook_id: 'clinical_v1',
          version: '1.0.0',
          unit_of_analysis: 'paper',
          global_rules: ['Cite verbatim evidence.'],
          fields: [
            { id: 'is_blinded', type: 'boolean', section: 'Design', rq: 'RQ1', question: 'Blinded?' },
            { id: 'n_patients', type: 'numeric', section: 'Sample', rq: 'RQ1', question: 'N?' },
            { id: 'summary_note', type: 'free_text', section: 'Notes', rq: 'RQ1', question: 'Summary?' },
            { id: 'outcome_metric', type: 'measurement', section: 'Metrics', rq: 'RQ1', question: 'Metric?' },
            { id: 'domain', type: 'single_choice', section: 'Design', rq: 'RQ1', question: 'Domain?', codes: [{ code: 'CARDIO', label: 'Cardio' }, { code: 'OTHER', label: 'Other' }] },
          ],
        }),
        JSON.stringify([{ id: 'MIN_N', description: 'N >= 10', expression: 'n_patients >= 10', severity: 'WARNING' }]),
        pvId
      );
    freezeProtocol(container, projectId, pvId);
    const rec = createManualRecord(container, projectId, { title: 'Clinical Study 1', authors: 'A', year: '2025' });
    if (!rec.ok || !rec.value.recordId) throw new Error('rec');
    recordId = rec.value.recordId;
    container.fulltexts.insertFileWithTextsAndEvent(
      projectId,
      { id: 'ft_1', projectId, recordId, relativePath: 'pdfs/p.pdf', fileName: 'p.pdf', fileSha256: 'abc', sizeBytes: 100, pageCount: 1, matchedBy: 'MANUAL', createdAt: '2026-01-01T00:00:00Z' },
      [{ id: 'pt_1', projectId, fileId: 'ft_1', extractorVersion: 3, pageNumber: 3, textRaw: 'Patients were not blinded (n=0).', textNorm: 'patients were not blinded (n=0).', createdAt: '2026-01-01T00:00:00Z' }],
      { id: 'ev_1', projectId, recordId, status: 'RETRIEVED', source: 'MANUAL', notRetrievedReason: null, fileId: 'ft_1', detailJson: '{}', createdAt: '2026-01-01T00:00:00Z' }
    );
    container.dbHandle.sqlite
      .prepare('INSERT INTO file_checks (id, project_id, file_id, status, reasons_json, checked_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run('fc_1', projectId, 'ft_1', 'OK', '[]', '2026-01-01T00:00:00Z');
    container.screening.insertHumanDecision(projectId, {
      id: 'hd_s2', projectId, recordId, stage: 'STAGE_2', mode: 'STANDARD', sampleId: null,
      decision: 'INCLUDE', primaryCode: null, allCodes: [], qaScoresJson: null, qaTotal: null, qaBand: null, rationale: 'inc', protocolVersionId: pvId, createdAt: '2026-01-01T00:00:00Z',
    });
  });

  afterEach(() => {
    container?.close();
    if (prevPdfRoot === undefined) delete process.env.SLR_PDF_ROOT;
    else process.env.SLR_PDF_ROOT = prevPdfRoot;
    try { fs.rmSync(pdfDir, { recursive: true, force: true }); } catch { /* ignore */ }
  });

  it('saves boolean=false, numeric=0, free_text via POST /coding, mirrors to HITL, and returns consistencyRules in GET /coding', async () => {
    const getRes = await handleGetCodingWorkbench(projectId, new Request('http://127.0.0.1/api/projects/p/coding'), container);
    expect(getRes.status).toBe(200);
    const getJson = (await getRes.json()) as { consistencyRules: Array<{ id: string }> };
    expect(getJson.consistencyRules.map((r) => r.id)).toEqual(['MIN_N']);

    const payload: Stage4Payload = {
      evidence: [{ id: 'E1', quote: 'Patients were not blinded (n=0).', location: 'p.3', quote_verified: 'NORMALISED', page: 3 }],
      fields: {
        is_blinded: { status: 'CODED', value: false, evidence_ids: ['E1'] },
        n_patients: { status: 'CODED', value: 0, unit: 'pts', evidence_ids: ['E1'] },
        summary_note: { status: 'CODED', value: 'Pilot', evidence_ids: ['E1'] },
        outcome_metric: { status: 'CODED', value: '95', unit: '%', evidence_ids: ['E1'] },
        domain: { codes: ['OTHER'], other_text: 'Oncology', evidence_ids: ['E1'] },
      },
    };
    const postRes = await handlePostCodingAction(projectId, new Request('http://127.0.0.1/api/projects/p/coding', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'review', recordId, payload, reviewerId: 'r1', protocolVersionId: pvId }),
    }), container);
    expect(postRes.status).toBe(200);
    const hitl = container.hitlDecisions.listByProtocolStage(projectId, pvId, 4);
    expect(hitl[0]?.extracted.is_blinded).toBe(false);
    expect(hitl[0]?.extracted.n_patients).toBe('0 pts');
    expect(hitl[0]?.verifiedQuotes[0]?.verified).toBe(true);
  });

  it('targets matchOtherTexts in amendCodebook, re-validates against new codebook, and computes scalar/measurement agreement + [Page N] migration', async () => {
    const rec2 = createManualRecord(container, projectId, { title: 'Clinical Study 2', authors: 'B', year: '2025' });
    if (!rec2.ok || !rec2.value.recordId) throw new Error('rec2');
    const rec2Id = rec2.value.recordId;
    const basePayload = (otherText: string): Stage4Payload => ({
      evidence: [{ id: 'E1', quote: 'Patients were not blinded (n=0).', location: 'p.3' }],
      fields: {
        is_blinded: { status: 'CODED', value: false, evidence_ids: ['E1'] },
        n_patients: { status: 'CODED', value: 12, unit: 'pts', evidence_ids: ['E1'] },
        summary_note: { status: 'CODED', value: 'ok', evidence_ids: ['E1'] },
        outcome_metric: { status: 'CODED', value: '95', unit: '%', evidence_ids: ['E1'] },
        domain: { codes: ['OTHER'], other_text: otherText, evidence_ids: ['E1'] },
      },
    });
    for (const [rid, oTxt] of [[recordId, 'Oncology'], [rec2Id, 'Neurology']] as const) {
      await handlePostCodingAction(projectId, new Request('http://127.0.0.1/api/projects/p/coding', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'review', recordId: rid, payload: basePayload(oTxt), reviewerId: 'r1', protocolVersionId: pvId }),
      }), container);
    }

    const amendRes = await handlePostCodingAction(projectId, new Request('http://127.0.0.1/api/projects/p/coding', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'amend', fromProtocolVersion: '1.0.0', toProtocolVersion: '1.0.1',
        fieldId: 'domain', fromCode: 'OTHER', newCode: 'ONCO', newLabel: 'Oncology',
        rationale: 'split oncology', matchOtherTexts: ['Oncology'],
      }),
    }), container);
    expect(amendRes.status).toBe(201);
    const amendJson = (await amendRes.json()) as { affectedCount: number; affectedRecordsCount: number };
    expect(amendJson.affectedCount).toBe(1);
    expect(amendJson.affectedRecordsCount).toBe(1);
    const rec1After = container.coding.getCurrentByRecordId(projectId, recordId, 'HUMAN');
    const rec2After = container.coding.getCurrentByRecordId(projectId, rec2Id, 'HUMAN');
    expect((rec1After?.payload.fields.domain as { codes?: string[] })?.codes).toEqual(['ONCO']);
    expect((rec2After?.payload.fields.domain as { codes?: string[] })?.codes).toEqual(['OTHER']);

    const uc = new CodingUseCases({ ...container, llmProvider: {
      generate: async () => ({
        rawResponseText: JSON.stringify(basePayload('Oncology')), rawRequestJson: '{}',
        inputTokens: 1, outputTokens: 1, thinkingTokens: 0, cachedTokens: 0, costUsd: 0, durationMs: 1,
      }),
    } as never });
    const runRes = await uc.executeStage4Run({ projectId, modelId: 'm', thinkingLevel: 'LOW', provider: 'MOCK', protocolVersionId: pvId, recordIds: [recordId] });
    expect(runRes.processedCount).toBe(1);
    const aiAfter = container.coding.getCurrentByRecordId(projectId, recordId, 'AI');
    expect(aiAfter?.payload.evidence[0]?.page).toBe(3);

    const agreementCsv = exportCodingAgreement(container, projectId);
    expect(agreementCsv).toContain('"is_blinded","boolean"');
    expect(agreementCsv).toContain('"n_patients","numeric"');
    expect(agreementCsv).toContain('"summary_note","free_text"');
    expect(agreementCsv).toContain('Normalized measurement match');

    const mig = applyHumanCodingExactMappings(container, projectId);
    expect(mig.updatedCount).toBe(0);
  });
});
