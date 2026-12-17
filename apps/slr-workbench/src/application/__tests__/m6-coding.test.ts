import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject, deleteProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { attachManualFullText } from '../use-cases/fulltext-use-cases';
import { createSimpleTestPdf } from './fixtures/m4-pdf-fixtures';
import {
  executeStage4Run, getCurrentCodingRecord, listCurrentCodingRecords, reviewCodingRecord,
} from '../use-cases/coding-use-cases';
import {
  amendCodebook, computeCodingAgreement, exportCodingAgreement, exportCodingLongCsv,
  exportCodingWideCsv, exportEvidenceSupplementCsv, listAmendments,
} from '../use-cases/coding-amendment-use-cases';
import type { Stage4Payload } from '@/domain/coding/types';

function recordHumanStage2Inclusion(
  container: AppContainer, projectId: string, recordId: string
) {
  const nowIso = container.clock.nowIso();
  container.screening.insertHumanDecision(projectId, {
    id: `dec-s1-${recordId}`, projectId, recordId, stage: 'STAGE_1', mode: 'STANDARD',
    sampleId: null, decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [], qaScoresJson: null,
    qaTotal: null, qaBand: null, rationale: 'Stage 1 include', protocolVersionId: null, createdAt: nowIso,
  });
  container.screening.insertHumanDecision(projectId, {
    id: `dec-s2-${recordId}`, projectId, recordId, stage: 'STAGE_2', mode: 'STANDARD',
    sampleId: null, decision: 'INCLUDE', primaryCode: 'NONE',
    allCodes: [], qaScoresJson: null,
    qaTotal: null, qaBand: null, rationale: 'Confirmed Stage 2 human inclusion', protocolVersionId: null, createdAt: nowIso,
  });
}

describe('M6 Stage 4 coding, human review, amendment, and CSV exports', () => {
  let container: AppContainer;

  beforeEach(async () => {
    container = await createContainer({ dbPath: ':memory:' });
  });
  afterEach(() => {
    container.close();
  });
  it(
    'runs Stage 4 coding on papers, supports human review, codebook amendment, and exports',
    { timeout: 60000 },
    async () => {
    // 1. Create project and seed protocol
    const projectRes = createProject(container, {
      name: 'M6 Stage 4 Project',
      description: 'Acceptance test for Stage 4 coding engine',
    });
    expect(projectRes.ok).toBe(true);
    if (!projectRes.ok) throw new Error('Failed to create project');
    const project = projectRes.value;
    const seedRes = seedProtocolFromDocs(container, project.id);
    expect(seedRes.ok).toBe(true);
    if (!seedRes.ok) throw new Error('Failed to seed protocol');
    const v1 = seedRes.value;
    const freezeRes = freezeProtocol(container, project.id, v1.id);
    expect(freezeRes.ok).toBe(true);

    // 2. Insert 3 candidate papers with full text
    const r1 = createManualRecord(container, project.id, {
      title: 'Edge digital twin deployment on STM32 microcontrollers',
      abstract: 'We build an edge digital twin prototype with real-time feedback on STM32H7.',
      authors: 'Smith, J.', year: '2026', venue: 'IEEE Trans. Ind. Inf.', doi: '10.1109/TII.2026.001',
    });
    expect(r1.ok).toBe(true);
    if (!r1.ok || !r1.value.recordId) throw new Error('Failed to create r1');
    const paper1Id = r1.value.recordId;

    const r2 = createManualRecord(container, project.id, {
      title: 'Greenhouse agricultural digital replica for micro-climate control',
      abstract: 'An agricultural greenhouse digital replica deployed on embedded devices.',
      authors: 'Green, A.', year: '2026', venue: 'Comput. Electron. Agric.', doi: '10.1016/j.compag.2026.002',
    });
    expect(r2.ok).toBe(true);
    if (!r2.ok || !r2.value.recordId) throw new Error('Failed to create r2');
    const paper2Id = r2.value.recordId;

    const r3 = createManualRecord(container, project.id, {
      title: 'Precision aquaculture digital twin',
      abstract: 'Digital twin monitoring system for automated fish feeding tanks.',
      authors: 'Fisher, B.', year: '2026', venue: 'Aquacult. Eng.', doi: '10.1016/j.aquaeng.2026.003',
    });
    expect(r3.ok).toBe(true);
    if (!r3.ok || !r3.value.recordId) throw new Error('Failed to create r3');
    const paper3Id = r3.value.recordId;

    await attachManualFullText(container, project.id, {
      recordId: paper1Id, fileName: 'paper1.pdf',
      rawContent: await createSimpleTestPdf('Edge Digital Twin Architectures', 'We deployed an edge digital twin prototype on STM32H743ZI. The mean execution duration was 118.2 us with a maximum observed WCET of 124.6 us on target.'),
    });
    await attachManualFullText(container, project.id, {
      recordId: paper2Id, fileName: 'paper2.pdf',
      rawContent: await createSimpleTestPdf('Greenhouse Digital Twin', 'We present an agricultural greenhouse digital replica. Latency was measured on target.'),
    });
    await attachManualFullText(container, project.id, {
      recordId: paper3Id, fileName: 'paper3.pdf',
      rawContent: await createSimpleTestPdf('Aquaculture Monitoring System', 'We deployed a precision aquaculture monitoring system. Inference time was evaluated.'),
    });

    recordHumanStage2Inclusion(container, project.id, paper1Id);
    recordHumanStage2Inclusion(container, project.id, paper2Id);
    recordHumanStage2Inclusion(container, project.id, paper3Id);

    // 3. Execute Stage 4 coding run
    const runResult = await executeStage4Run(container, {
      projectId: project.id,
      protocolVersionId: v1.id,
      modelId: 'gemini-3.1-pro-preview',
      thinkingLevel: 'HIGH',
      provider: 'MOCK',
    });

    expect(runResult.processedCount).toBe(3);
    expect(runResult.validCount).toBe(3);
    expect(runResult.errorCount).toBe(0);

    const records = listCurrentCodingRecords(container, project.id);
    expect(records.length).toBe(3);

    const rec1 = getCurrentCodingRecord(container, project.id, paper1Id)!;
    expect(rec1).toBeDefined();
    expect(rec1.coderType).toBe('AI');
    expect(rec1.derived.status_LATENCY).toBe('R');
    expect(rec1.derived.lowest_twin_tier).toBe('MCU');
    expect(rec1.validation.status).toBe('VALID');

    const rec2 = getCurrentCodingRecord(container, project.id, paper2Id)!;
    expect(rec2.derived.agri_label).toBe('Agricultural (CEA)');

    const rec3 = getCurrentCodingRecord(container, project.id, paper3Id)!;
    const domainField = rec3.payload.fields['domain'];
    expect(domainField && 'codes' in domainField ? domainField.codes : []).toContain('OTHER');

    // 4. Human Review & Correction of Paper 1
    const currentPayload: Stage4Payload = {
      ...rec1.payload,
      fields: {
        ...rec1.payload.fields,
        physical_twin_type: {
          codes: ['EMULATED'],
          evidence_ids: ['E1'],
        },
      },
    };

    const humanRecord = reviewCodingRecord(container, {
      projectId: project.id,
      recordId: paper1Id,
      payload: currentPayload,
      reviewerId: 'researcher-alice',
    });

    expect(humanRecord.coderType).toBe('HUMAN');
    expect(humanRecord.coderId).toBe('researcher-alice');
    expect(humanRecord.derived.hil_flag).toBe(true);

    // Check records: AI and human records are both current (neither supersedes the other)
    const allPaper1Records = container.coding.listByRecordId(project.id, paper1Id);
    expect(allPaper1Records.length).toBe(2);
    const oldRec = allPaper1Records.find((r) => r.id === rec1.id)!;
    expect(oldRec.supersededBy).toBeNull();

    // 5. Codebook amendment workflow for OTHER domain
    const amendmentResult = amendCodebook(container, {
      projectId: project.id,
      fromProtocolVersion: v1.semver,
      toProtocolVersion: '1.1.0-draft',
      fieldId: 'domain',
      fromCode: 'OTHER',
      newCode: 'PRECISION_AQUACULTURE',
      newLabel: 'Precision Aquaculture',
      rationale: 'Fish farming digital twins appear with sufficient empirical frequency.',
    });

    expect(amendmentResult.affectedCount).toBe(1);
    const amendments = listAmendments(container, project.id);
    expect(amendments.length).toBe(1);
    expect(amendments[0]?.newCode).toBe('PRECISION_AQUACULTURE');

    // 6. CSV exports
    const longCsv = exportCodingLongCsv(container, project.id);
    expect(longCsv).toContain('paper_id,bibtex_key,field_id');
    expect(longCsv).toContain('HUMAN');

    const wideCsv = exportCodingWideCsv(container, project.id);
    expect(wideCsv).toContain('paper_id,bibtex_key,coder_type');
    expect(wideCsv).toContain('status_LATENCY');
    expect(wideCsv).toContain('hil_flag');
    expect(wideCsv).toContain('HUMAN');

    const suppCsv = exportEvidenceSupplementCsv(container, project.id);
    expect(suppCsv).toContain('paper_id,bibtex_key,field_id,code,quote,location,quote_verified');

    // 7. Agreement computation
    const agreementCsv = computeCodingAgreement(
      container,
      [rec1],
      [humanRecord],
      [
        {
          fieldId: 'twin_label',
          fieldType: 'single_choice',
          n: 1,
          percentAgreement: 1.0,
          kappa: 1.0,
          flagLowAgreement: false,
        },
      ]
    );
    expect(agreementCsv).toContain('field_id,field_type,n,percent_agreement,wilson_ci95_lower,wilson_ci95_upper,cohen_kappa,kappa_bootstrap_ci95_lower,kappa_bootstrap_ci95_upper,mean_jaccard,flag_low_agreement,agreement_measure');

    const projectAgreementCsv = exportCodingAgreement(container, project.id);
    expect(projectAgreementCsv).toContain('twin_label');
    expect(projectAgreementCsv).toContain('wilson_ci95_lower');

    // 8. Cascade delete on project deletion
    const delRes = deleteProject(container, { projectId: project.id });
    expect(delRes.ok).toBe(true);
    expect(container.coding.listAllCurrent(project.id)).toEqual([]);
    expect(listAmendments(container, project.id)).toEqual([]);
  });

  it('handles edge cases: unverified quotes, re-running, and missing records', async () => {
    const projectRes = createProject(container, { name: 'M6 Edge Cases' });
    expect(projectRes.ok).toBe(true);
    if (!projectRes.ok) throw new Error();
    const project = projectRes.value;

    const seedRes = seedProtocolFromDocs(container, project.id);
    expect(seedRes.ok).toBe(true);
    if (!seedRes.ok) throw new Error();
    freezeProtocol(container, project.id, seedRes.value.id);

    const r1 = createManualRecord(container, project.id, {
      title: 'Study with [SIMULATE_STAGE4_UNVERIFIED_QUOTE]',
      abstract: 'Abstract testing unverified quote flag.',
    });
    expect(r1.ok).toBe(true);
    if (!r1.ok || !r1.value.recordId) throw new Error();
    const pid = r1.value.recordId;

    await attachManualFullText(container, project.id, {
      recordId: pid,
      fileName: 'unverified_quote.pdf',
      rawContent: await createSimpleTestPdf('Study with [SIMULATE_STAGE4_UNVERIFIED_QUOTE]', 'Some test text content.'),
    });

    recordHumanStage2Inclusion(container, project.id, pid);

    // First run with unverified quote -> flaggedCount
    const res1 = await executeStage4Run(container, {
      projectId: project.id,
      protocolVersionId: seedRes.value.id,
      modelId: 'gemini-3.1-pro-preview',
      thinkingLevel: 'HIGH',
      provider: 'MOCK',
      recordIds: [pid],
    });
    expect(res1.flaggedCount).toBe(1);

    // Second run -> tests supersede existing
    const res2 = await executeStage4Run(container, {
      projectId: project.id,
      protocolVersionId: seedRes.value.id,
      modelId: 'gemini-3.1-pro-preview',
      thinkingLevel: 'HIGH',
      provider: 'MOCK',
      recordIds: [pid],
    });
    expect(res2.processedCount).toBe(1);

    // Error cases
    await expect(executeStage4Run(container, {
      projectId: 'missing-proj', protocolVersionId: seedRes.value.id, modelId: 'm', thinkingLevel: 'HIGH', provider: 'MOCK',
    })).rejects.toThrow();

    await expect(executeStage4Run(container, {
      projectId: project.id, protocolVersionId: '', modelId: 'm', thinkingLevel: 'HIGH', provider: 'MOCK',
    })).rejects.toThrow('Stage 4 start requires an explicit protocolVersionId.');

    expect(() =>
      reviewCodingRecord(container, {
        projectId: project.id, recordId: 'missing-rec', payload: { evidence: [], fields: {} }, reviewerId: 'rev',
      })
    ).toThrow();
  });
});
