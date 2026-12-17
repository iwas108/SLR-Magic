import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handleExportVerificationPack } from '@/api/reporting-handlers';
import type { CodingRecordEntity, Stage4Payload } from '@/domain/coding/types';
import type { VerificationPackDocument } from '@/domain/reporting/verification-pack';
import { createContainer, type AppContainer } from '@/infra/container';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { reviewCodingRecord } from '../use-cases/coding-review-use-cases';

function seedStage2Paper(
  container: AppContainer,
  projectId: string,
  protocolVersionId: string,
  params: {
    title: string; authors: string; year: number; doi: string; ec6Reasoning: string; ec6Quote: string;
    stage2Decision: 'INCLUDE' | 'EXCLUDE'; pdfFileName: string; relativePath?: string; sizeBytes?: number;
  }
): string {
  const recRes = createManualRecord(container, projectId, {
    title: params.title, authors: params.authors, year: String(params.year), doi: params.doi,
  });
  if (!recRes.ok || !recRes.value.recordId) throw new Error('Record creation failed');
  const recordId = recRes.value.recordId;
  const now = '2026-03-01T10:00:00Z';

  container.screening.insertHumanDecision(projectId, {
    id: `s1-${recordId}`, projectId, recordId, stage: 'STAGE_1', mode: 'STANDARD', sampleId: null,
    decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [], qaScoresJson: null, qaTotal: null, qaBand: null,
    rationale: 'Pass T/A', protocolVersionId, createdAt: now,
  });

  const runId = `run-s2-${recordId}`;
  const jobId = `job-s2-${recordId}`;
  const llmCallId = `call-s2-${recordId}`;
  container.screening.insertRunWithJobs(
    projectId,
    {
      id: runId, projectId, protocolVersionId, stage: 'STAGE_2', runKind: 'PRODUCTION',
      provider: 'MOCK', modelId: 'mock-model', thinkingLevel: 'LOW', temperature: 0, serviceTier: 'standard',
      maxOutputTokens: 2048, concurrency: 1, minDelayMs: 0, budgetCapUsd: 1, spentUsd: 0, status: 'COMPLETED',
      totalJobs: 1, completedJobs: 1, failedJobs: 0, promptSha256: 'p', schemaSha256: 's', modelDataSha256: null,
      pdfTokensPerPage: null, createdAt: '2026-03-01T09:00:00Z', startedAt: '2026-03-01T09:00:00Z', finishedAt: now,
    },
    [{
      id: jobId, projectId, runId, recordId, status: 'SUCCEEDED', attempts: 1,
      lastError: null, createdAt: '2026-03-01T09:00:00Z', updatedAt: now,
    }]
  );

  const makeCriterion = (status: 'VIOLATED' | 'NOT_VIOLATED', reasoning: string, quote: string) => ({
    status, reasoning, quotes: quote ? [{ quote, location: 'Sec. 3' }] : [], needs_human: false,
  });
  container.screening.insertLlmCall(projectId, {
    id: llmCallId, projectId, runId, jobId, recordId, attemptNumber: 1,
    provider: 'MOCK', modelId: 'mock-model', thinkingLevel: 'LOW', status: 'completed',
    errorCode: null, errorMessage: null, interactionId: null, serviceTier: 'standard', temperature: 0,
    maxOutputTokens: 2048, inputMethod: 'text_only', pdfSha256: null, fileUri: null,
    requestHash: `req-${recordId}`, rawResponseText: '{}', rawRequestJson: null,
    inputTokens: 10, outputTokens: 10, thinkingTokens: 0, cachedTokens: 0, usageJson: null,
    costUsd: 0, durationMs: 5, sdkVersion: null, createdAt: now,
  });
  container.screening.insertStageResult(projectId, {
    id: `sr2-${recordId}`, projectId, runId, llmCallId, recordId, stage: 'STAGE_2',
    payload: {
      criteria: {
        EC1: makeCriterion('NOT_VIOLATED', 'English journal paper', ''),
        EC4: makeCriterion('NOT_VIOLATED', 'Edge device is MCU', 'STM32H7 controller'),
        EC5: makeCriterion('NOT_VIOLATED', 'Coupled digital twin', 'closed-loop update'),
        EC6: makeCriterion('NOT_VIOLATED', params.ec6Reasoning, params.ec6Quote),
        EC7: makeCriterion('NOT_VIOLATED', 'No exclusion', ''),
        EC8: makeCriterion('NOT_VIOLATED', 'Full text complete', ''),
        EC9: makeCriterion('NOT_VIOLATED', 'Edge deployment primary', ''),
      },
      twin_label: 'DT_SELF',
      hil: false,
    },
    derived: { decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [], needsHuman: false, needsHumanReasons: [], quoteChecks: [] },
    decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [], qaTotal: null, qaBand: null,
    needsHuman: false, needsHumanReasons: [], quoteChecks: [], createdAt: now,
  });

  container.screening.insertHumanDecision(projectId, {
    id: `s2-${recordId}`, projectId, recordId, stage: 'STAGE_2', mode: 'STANDARD', sampleId: null,
    decision: params.stage2Decision, primaryCode: params.stage2Decision === 'EXCLUDE' ? 'EC-6' : 'NONE',
    allCodes: params.stage2Decision === 'EXCLUDE' ? ['EC-6'] : [],
    qaScoresJson: null, qaTotal: null, qaBand: null,
    rationale: `Human Stage 2 ${params.stage2Decision}`, protocolVersionId, createdAt: '2026-03-02T10:00:00Z',
  });

  const fileId = `file-${recordId}`;
  container.fulltexts.insertFileWithTextsAndEvent(
    projectId,
    {
      id: fileId, projectId, recordId, fileName: params.pdfFileName,
      relativePath: params.relativePath ?? `pdfs/${projectId}/${params.pdfFileName}`, fileSha256: `sha-${recordId}`,
      sizeBytes: params.sizeBytes ?? 1024, pageCount: 6, matchedBy: 'MANUAL', createdAt: now,
    },
    [{
      id: `pg-${recordId}-1`, projectId, fileId, pageNumber: 1,
      textRaw: 'Sample page text', textNorm: 'sample page text', extractorVersion: 2, createdAt: now,
    }],
    {
      id: `ev-${recordId}`, projectId, recordId, status: 'RETRIEVED', source: 'MANUAL',
      notRetrievedReason: null, fileId, detailJson: '{}', createdAt: now,
    }
  );
  return recordId;
}

describe('M5.40 Read-Only Verification Pack Export', () => {
  let container: AppContainer;
  let tmpRoot: string;

  beforeEach(async () => {
    container = await createContainer({ dbPath: ':memory:' });
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m540-verify-'));
  });

  afterEach(() => {
    container.close();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('writes includes.json and includes.csv cleanly for current Stage 2 includes with zero DB writes and no PDF copies', async () => {
    const projRes = createProject(container, { name: 'Verification Pack Project' });
    if (!projRes.ok) throw new Error('Project failed');
    const projectId = projRes.value.id;

    const v1 = seedProtocolFromDocs(container, projectId);
    if (!v1.ok) throw new Error('Seed protocol failed');
    freezeProtocol(container, projectId, v1.value.id);
    const codebook = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'docs/codebook_v2_draft.json'), 'utf8'));
    const protoId = 'proto-v230';
    container.protocols.insert(projectId, {
      ...v1.value, id: protoId, parentVersionId: v1.value.id, versionNumber: 2,
      semver: '2.3.0', status: 'FROZEN', codebook, createdAt: '2026-01-01T00:00:00Z', frozenAt: '2026-01-01T00:00:00Z',
    });

    const inc1 = seedStage2Paper(container, projectId, protoId, {
      title: 'Edge Twin Motor Controller', authors: 'Alpha, A.', year: 2025, doi: '10.1000/alpha',
      ec6Reasoning: 'Reports inference latency and RAM.', ec6Quote: '1.8 ms inference time on MCU',
      stage2Decision: 'INCLUDE', pdfFileName: 'alpha_2025.pdf',
      relativePath: `pdfs/${projectId}/874J4M1P_56b0766fdb74.pdf`,
    });
    const inc2 = seedStage2Paper(container, projectId, protoId, {
      title: 'Flagged Twin Study', authors: 'Beta, B.', year: 2026, doi: '10.1000/beta',
      ec6Reasoning: 'Mentions qualitative speed.', ec6Quote: 'fast enough for monitoring',
      stage2Decision: 'INCLUDE', pdfFileName: 'beta_2026.pdf',
      relativePath: `pdfs/${projectId}/manual/WNVT0BWP_651fadbda0cd.pdf`,
    });
    const inc3Deriv = seedStage2Paper(container, projectId, protoId, {
      title: 'Oversized Twin Study', authors: 'Delta, D.', year: 2026, doi: '10.1000/delta',
      ec6Reasoning: 'Reports energy on target.', ec6Quote: '4.2 W mean power',
      stage2Decision: 'INCLUDE', pdfFileName: 'delta_original.pdf',
      relativePath: `pdfs/${projectId}/OVRSZ123_aaaabbbbcccc.pdf`, sizeBytes: 60 * 1024 * 1024,
    });
    container.fileDerivatives.insertDerivative(projectId, {
      id: 'deriv-inc3', projectId, recordId: inc3Deriv, originalFileId: `file-${inc3Deriv}`,
      originalSha256: `sha-${inc3Deriv}`, derivedSha256: 'dsha-inc3',
      derivedRelPath: `pdfs/${projectId}/derived/file-${inc3Deriv}_150_Q80.pdf`,
      originalSizeBytes: 60 * 1024 * 1024, derivedSizeBytes: 25_000_000, pageCount: 12,
      method: 'NODE_IMAGE_DOWNSAMPLE', ladderRung: '150_Q80', paramsJson: '{}',
      toolVersionsJson: '{}', validationJson: '{}', status: 'CONFIRMED',
      confirmedBy: 'researcher', confirmedAt: '2026-03-02T12:00:00Z', rejectionReason: null,
      createdAt: '2026-03-02T11:50:00Z',
    });
    const excl1 = seedStage2Paper(container, projectId, protoId, {
      title: 'Re-excluded Simulation Study', authors: 'Gamma, C.', year: 2026, doi: '10.1000/gamma',
      ec6Reasoning: 'No target measurement.', ec6Quote: 'simulated only',
      stage2Decision: 'EXCLUDE', pdfFileName: 'gamma_2026.pdf',
    });

    const aiPayload1: Stage4Payload = {
      evidence: [{ id: 'E1', quote: '1.8 ms mean step latency on STM32', location: 'Table 2, p. 5' }],
      fields: {
        topology: { codes: ['EDGE_ONLY'], evidence_ids: ['E1'] },
        test_setting: { codes: ['HIL'], evidence_ids: ['E1'] },
        physical_twin_type: { codes: ['REAL'], evidence_ids: ['E1'] },
        hardware_units: {
          status: 'CODED',
          items: [{ unit_id: 'u1', model_verbatim: 'STM32H7', role: 'TWIN_HOST', tier: 'MCU', evidence_ids: ['E1'] }],
        },
        models: {
          status: 'CODED',
          items: [{ name_verbatim: 'Compact EKF', family: 'ESTIMATOR', function: 'STATE_ESTIMATION', role: 'DEPLOYED', host: 'EDGE', device_ref: 'u1', model_update: 'STATIC', accuracy_reporting: 'ON_TARGET', evidence_ids: ['E1'] }],
        },
        runtime_measurements: {
          status: 'CODED',
          items: [
            {
              dimension: 'LATENCY', metric_type: 'LAT_STEP', metric_verbatim: 'mean step time',
              value: '1.8', unit: 'ms', statistic: 'mean', scope: 'MODEL',
              measured_on: 'TARGET', phase: 'RUNTIME', device_ref: 'u1',
              location: 'Table 2, p. 5', evidence_ids: ['E1'],
            },
            {
              dimension: 'MEMORY', metric_type: 'MEM_RAM', metric_verbatim: 'RAM footprint mentioned',
              value: 'NR', unit: 'NR', statistic: 'NR', scope: 'MODEL',
              measured_on: 'TARGET', phase: 'RUNTIME', device_ref: 'u1',
              location: 'Sec. 4', evidence_ids: ['E1'],
            },
          ],
        },
      },
    };
    const coding1: CodingRecordEntity = {
      id: 'ai-inc1', projectId, recordId: inc1, protocolVersionId: protoId, coderType: 'AI', coderId: 'gemini',
      codebookVersion: '2.3.0', codebookSha256: 'sha', promptTemplateId: 'stage4', promptHash: 'h',
      llmAuditLogId: null, payload: aiPayload1, validation: { status: 'VALID', flags: [], unverifiedQuotes: [] },
      derived: {
        status_LATENCY: 'R', status_MEMORY: 'M', status_ENERGY: 'N', status_THERMAL: 'N',
        status_NETWORK: 'N', status_COMPUTE_UTIL: 'N', status_SIZE_MASS: 'N',
        lowest_twin_tier: 'MCU', agri_label: 'Non-Agricultural', hil_flag: true,
      },
      status: 'VALID', supersededBy: null, createdAt: '2026-03-03T10:00:00Z',
    };
    container.coding.insertCodingRecord(projectId, coding1);

    // Save an INCOMPLETE blind coding on inc1 -> must NOT become coding of record
    reviewCodingRecord(container, {
      projectId, recordId: inc1,
      payload: { evidence: [], fields: { topology: { codes: ['EDGE_CLOUD'], evidence_ids: [] } } },
      reviewerId: 'researcher', protocolVersionId: protoId,
    });

    const auditBefore = container.auditEvents.listByProject(projectId).length;
    const totalChangesBefore = (container.sqlite.prepare('SELECT total_changes() as c').get() as { c: number }).c;

    const res = await handleExportVerificationPack(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/reports/verification-pack`, { method: 'POST' }),
      { containerOverride: container, exportsRootDir: tmpRoot }
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { outputDir: string; files: string[]; includedCount: number };
    expect(body.includedCount).toBe(3);
    expect(body.files).toEqual(['includes.json', 'includes.csv', 'decisions_since.json', 'decisions_since.csv', 'tiebreak_check.json']);

    // Verify ZERO DB writes and ONLY five output files (no PDFs copied)
    const auditAfter = container.auditEvents.listByProject(projectId).length;
    const totalChangesAfter = (container.sqlite.prepare('SELECT total_changes() as c').get() as { c: number }).c;
    expect(auditAfter).toBe(auditBefore);
    expect(totalChangesAfter).toBe(totalChangesBefore);
    expect(fs.readdirSync(body.outputDir).sort()).toEqual(['decisions_since.csv', 'decisions_since.json', 'includes.csv', 'includes.json', 'tiebreak_check.json']);

    const doc = JSON.parse(fs.readFileSync(path.join(body.outputDir, 'includes.json'), 'utf8')) as VerificationPackDocument;
    expect(doc.included_count).toBe(3);
    expect(doc.includes.map((i) => i.record_id)).not.toContain(excl1);

    const p1 = doc.includes.find((i) => i.record_id === inc1)!;
    expect(p1.pdf_filename).toBe('alpha_2025.pdf');
    expect(p1.pdf_stored_path).toBe(`${projectId}/874J4M1P_56b0766fdb74.pdf`);
    expect(p1.pdf_original_path).toBeUndefined();
    expect(p1.stage2.decision).toBe('INCLUDE');
    expect(p1.stage2.criteria['EC-6']?.rationale).toBe('Reports inference latency and RAM.');
    expect(p1.stage2.criteria['EC-6']?.quotes[0]?.quote).toBe('1.8 ms inference time on MCU');
    expect(p1.stage4?.coding_id).toBe('ai-inc1');
    expect(p1.stage4?.runtime_measurements).toHaveLength(2);
    expect(p1.stage4?.runtime_measurements[0]).toMatchObject({
      value: '1.8', unit: 'ms', statistic: 'mean', metric_type: 'LAT_STEP', scope: 'MODEL',
      device_ref: 'u1', quote: '1.8 ms mean step latency on STM32', location: 'Table 2, p. 5', rmn: 'R',
    });
    expect(p1.stage4?.runtime_measurements[1]?.rmn).toBe('M');
    expect(p1.stage4?.hardware_units).toEqual([
      { unit_id: 'u1', model_verbatim: 'STM32H7', tier: 'MCU', role: 'TWIN_HOST' },
    ]);
    expect(p1.stage4?.models).toEqual([
      { name_verbatim: 'Compact EKF', family: 'ESTIMATOR', function: 'STATE_ESTIMATION', host: 'EDGE', role: 'DEPLOYED', device_ref: 'u1' },
    ]);
    expect(p1.stage4?.derived_flags.hil_flag).toBe(true);

    const p2 = doc.includes.find((i) => i.record_id === inc2)!;
    expect(p2.pdf_stored_path).toBe(`${projectId}/manual/WNVT0BWP_651fadbda0cd.pdf`);
    expect(p2.pdf_original_path).toBeUndefined();
    expect(p2.stage4).toBeNull();

    const p3 = doc.includes.find((i) => i.record_id === inc3Deriv)!;
    expect(p3.pdf_filename).toBe('delta_original.pdf');
    expect(p3.pdf_stored_path).toBe(`${projectId}/derived/file-${inc3Deriv}_150_Q80.pdf`);
    expect(p3.pdf_original_path).toBe(`${projectId}/OVRSZ123_aaaabbbbcccc.pdf`);

    const csv = fs.readFileSync(path.join(body.outputDir, 'includes.csv'), 'utf8');
    const lines = csv.trim().split('\n');
    expect(lines).toHaveLength(4);
    expect(lines[0]).toBe('id,title,pdf_filename,pdf_stored_path,pdf_original_path,r_count_LATENCY,r_count_MEMORY,r_count_ENERGY,r_count_THERMAL,r_count_NETWORK,r_count_COMPUTE_UTIL,flags');
    expect(csv).toContain(`${inc1},Edge Twin Motor Controller,alpha_2025.pdf,${projectId}/874J4M1P_56b0766fdb74.pdf,,1,0,0,0,0,0,hil_flag`);
    expect(csv).toContain(`${inc2},Flagged Twin Study,beta_2026.pdf,${projectId}/manual/WNVT0BWP_651fadbda0cd.pdf,,0,0,0,0,0,0,UNCODED`);
    expect(csv).toContain(`${inc3Deriv},Oversized Twin Study,delta_original.pdf,${projectId}/derived/file-${inc3Deriv}_150_Q80.pdf,${projectId}/OVRSZ123_aaaabbbbcccc.pdf,0,0,0,0,0,0,UNCODED`);
  });
});
