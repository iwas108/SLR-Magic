import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handleGetCodingWorkbench } from '@/api/coding-handlers';
import { handlePostValidationAction } from '@/api/validation-handlers';
import { createContainer, type AppContainer } from '@/infra/container';
import type { CodingRecordEntity, Stage4Payload } from '@/domain/coding/types';
import { computeSeededPermutation } from '@/domain/validation/sampling';
import type { CodingWorkbenchData } from '@/ui/screens/coding/types';
import { getUnsavedBlindCoreRecordIds, setBlindCoreRecordDirty } from '@/ui/lib/blind-core-draft-state';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { createOrUpdateStage3_4PilotSample } from '../use-cases/pilot-sample-use-cases';
import { drawIndependentCoreSample, exportIndependentCoreAgreementCsv, loadIndependentCoreCheckState } from '../use-cases/independent-core-use-cases';
import { replaceIneligibleIndependentCoreDraws } from '../use-cases/independent-core-replacement-use-case';
import { reviewCodingRecord } from '../use-cases/coding-review-use-cases';

function insertIncludedPaper(container: AppContainer, projectId: string, title: string): string {
  const res = createManualRecord(container, projectId, { title, authors: 'Author, A.', year: '2025' });
  if (!res.ok || !res.value.recordId) throw new Error(`Failed to insert ${title}`);
  const id = res.value.recordId;
  for (const stage of ['STAGE_1', 'STAGE_2', 'STAGE_3'] as const) {
    container.screening.insertHumanDecision(projectId, {
      id: `dec-${stage}-${id}`, projectId, recordId: id, stage, mode: 'STANDARD', sampleId: null,
      decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [], qaScoresJson: null, qaTotal: null, qaBand: null,
      rationale: `${stage} include`, protocolVersionId: null, createdAt: '2026-01-01T00:00:00Z',
    });
  }
  return id;
}

function makeAiRecord(projectId: string, recordId: string, protoId: string): CodingRecordEntity {
  const payload: Stage4Payload = {
    evidence: [{ id: 'E1', quote: 'Measured on target', location: 'Sec. 4' }],
    fields: {
      topology: { codes: ['EDGE_ONLY'], evidence_ids: ['E1'] },
      test_setting: { codes: ['LAB'], evidence_ids: ['E1'] },
      physical_twin_type: { codes: ['REAL'], evidence_ids: ['E1'] },
      hardware_units: { status: 'CODED', items: [{ unit_id: 'u1', model_verbatim: 'RPi 4', role: 'TWIN_HOST', tier: 'SBC', evidence_ids: ['E1'] }] },
      runtime_measurements: {
        status: 'CODED',
        items: [{ dimension: 'LATENCY', metric_type: 'LAT_STEP', metric_verbatim: 'step latency', value: '10', unit: 'ms', measured_on: 'TARGET', phase: 'RUNTIME', scope: 'EDGE_LOOP', device_ref: 'u1', location: 'Sec. 4', evidence_ids: ['E1'] }],
      },
    },
  };
  return {
    id: `ai-${recordId}`, projectId, recordId, protocolVersionId: protoId, coderType: 'AI', coderId: 'mock',
    codebookVersion: '2.3.0', codebookSha256: 'sha', promptTemplateId: 'stage4', promptHash: 'h',
    llmAuditLogId: null, payload, validation: { status: 'VALID', flags: [], unverifiedQuotes: [] },
    derived: { status_LATENCY: 'R', status_MEMORY: 'N', status_ENERGY: 'N', status_THERMAL: 'N', status_NETWORK: 'N', status_COMPUTE_UTIL: 'N', status_SIZE_MASS: 'N', lowest_twin_tier: 'SBC', agri_label: 'Other', hil_flag: false },
    status: 'VALID', supersededBy: null, createdAt: '2026-01-02T00:00:00Z',
  };
}

function excludeAtStage2(container: AppContainer, projectId: string, recordId: string, code: 'EC-5' | 'EC-6'): void {
  container.screening.insertHumanDecision(projectId, {
    id: `excl-s2-${recordId}-${Math.random().toString(36).slice(2, 7)}`,
    projectId, recordId, stage: 'STAGE_2', mode: 'STANDARD', sampleId: null,
    decision: 'EXCLUDE', primaryCode: code, allCodes: [code],
    qaScoresJson: null, qaTotal: null, qaBand: null,
    rationale: `Manual check excluded under ${code}`, protocolVersionId: null,
    createdAt: '2026-02-01T00:00:00Z',
  });
}

describe('M5.40 Independent Core Replacement Draw', () => {
  let container: AppContainer;

  beforeEach(async () => {
    container = await createContainer({ dbPath: ':memory:' });
  });

  afterEach(() => {
    container.close();
  });

  function setupProjectWithSample() {
    const projRes = createProject(container, { name: 'M5.40 Replacement' });
    if (!projRes.ok) throw new Error('Project failed');
    const projectId = projRes.value.id;
    const v1 = seedProtocolFromDocs(container, projectId);
    if (!v1.ok) throw new Error('Seed protocol failed');
    freezeProtocol(container, projectId, v1.value.id);
    const codebook = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'docs/codebook_v2_draft.json'), 'utf8'));
    const protoId = `proto-v230-${projectId}`;
    container.protocols.insert(projectId, {
      ...v1.value, id: protoId, parentVersionId: v1.value.id, versionNumber: 2,
      semver: '2.3.0', status: 'FROZEN', codebook, createdAt: '2026-01-01T00:00:00Z', frozenAt: '2026-01-01T00:00:00Z',
    });

    const pilotIds = Array.from({ length: 10 }, (_, i) => insertIncludedPaper(container, projectId, `Pilot ${i + 1}`));
    createOrUpdateStage3_4PilotSample(container, projectId, { recordIds: pilotIds });
    const manualIds = Array.from({ length: 5 }, (_, i) => insertIncludedPaper(container, projectId, `Manual Excl ${i + 1}`));
    const poolIds = Array.from({ length: 12 }, (_, i) => insertIncludedPaper(container, projectId, `Pool Paper ${i + 1}`));
    for (const id of [...pilotIds, ...manualIds, ...poolIds]) {
      container.coding.insertCodingRecord(projectId, makeAiRecord(projectId, id, protoId));
    }
    const drawRes = drawIndependentCoreSample(container, {
      projectId, seed: 'stage4-independent-core', targetSize: 5, excludedRecordIds: manualIds,
    });
    if (!drawRes.ok) throw new Error(drawRes.error);
    return { projectId, protoId, pilotIds, manualIds, poolIds, drawRes: drawRes.value };
  }

  it('withdraws ineligible draws append-only, continues seeded permutation skipping excluded/drawn IDs, preserves coded papers, and includes full provenance in both CSVs', async () => {
    const { projectId, protoId, pilotIds, manualIds, poolIds, drawRes } = setupProjectWithSample();
    const fullPerm = computeSeededPermutation(poolIds, 'stage4-independent-core');
    if (!fullPerm.ok) throw new Error('Perm failed');
    const perm = fullPerm.value;
    expect(drawRes.members.map((m) => m.recordId)).toEqual(perm.slice(0, 5));

    // Blind code member #1 before replacement (must remain untouched!)
    const codedMemberId = drawRes.members[0]!.recordId;
    const aiCoded = container.coding.getCurrentByRecordId(projectId, codedMemberId, 'AI')!;
    const blindSaved = reviewCodingRecord(container, {
      projectId, recordId: codedMemberId, payload: aiCoded.payload, reviewerId: 'researcher', protocolVersionId: protoId, codingRole: 'BLIND_CORE_CHECK',
    });
    expect(blindSaved.status).toBe('INCOMPLETE');

    // Exclude member #2 AND the very next permutation candidate perm[5] at Stage 2
    const withdrawnId = drawRes.members[1]!.recordId;
    excludeAtStage2(container, projectId, withdrawnId, 'EC-6');
    excludeAtStage2(container, projectId, perm[5]!, 'EC-5');

    const repRes = await handlePostValidationAction(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/validation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'replace_ineligible_independent_core_draws' }),
      }),
      container
    );
    expect(repRes.status).toBe(200);
    const repJson = (await repRes.json()) as { withdrawnCount: number; replacedCount: number; activeCount: number };
    expect(repJson).toMatchObject({ withdrawnCount: 1, replacedCount: 1, activeCount: 5 });

    // Original row kept forever in SQLite (6 total rows, none deleted)
    const rawMembers = container.validation.listSampleMembers(projectId, drawRes.sample.id);
    expect(rawMembers).toHaveLength(6);
    expect(rawMembers.map((m) => m.recordId)).toContain(withdrawnId);

    const state = loadIndependentCoreCheckState(container, projectId);
    expect(state.activeCount).toBe(5);
    expect(state.withdrawnCount).toBe(1);
    const withdrawnView = state.members.find((m) => m.recordId === withdrawnId)!;
    expect(withdrawnView.drawStatus).toBe('WITHDRAWN_INELIGIBLE');
    expect(withdrawnView.withdrawnReason).toContain('EC-6');
    expect(withdrawnView.withdrawnAt).toBeTruthy();

    // Replacement skips perm[5] (Stage 2 excluded) and picks perm[6]
    const expectedReplacementId = perm[6]!;
    expect(pilotIds).not.toContain(expectedReplacementId);
    expect(manualIds).not.toContain(expectedReplacementId);
    const repView = state.members.find((m) => m.recordId === expectedReplacementId)!;
    expect(repView.sampleOrder).toBe(6);
    expect(repView.drawStatus).toBe('ACTIVE');
    expect(repView.replacesSampleOrder).toBe(2);
    expect(repView.replacesRecordId).toBe(withdrawnId);
    expect(repView.replacementPopulationSource).toBe('STORED');
    const replacedEv = container.auditEvents.listByProject(projectId).find((e) => e.eventType === 'SAMPLE_MEMBER_REPLACED');
    expect(JSON.parse(replacedEv!.payloadJson).population_source).toBe('STORED');

    // Blind-coded member #1 untouched and active
    const codedView = state.members.find((m) => m.recordId === codedMemberId)!;
    expect(codedView.sampleOrder).toBe(1);
    expect(codedView.drawStatus).toBe('ACTIVE');
    expect(codedView.hasBlindHumanCoding).toBe(true);
    expect(state.report?.pairedPapers).toBe(1);

    // Coding queue filter reflects active members only (excludes withdrawnId, includes perm[6])
    const codingRes = await handleGetCodingWorkbench(projectId, new Request(`http://127.0.0.1/api/projects/${projectId}/coding`), container);
    const codingWb = (await codingRes.json()) as CodingWorkbenchData;
    expect(codingWb.independentCoreRecordIds).toHaveLength(5);
    expect(codingWb.independentCoreRecordIds).not.toContain(withdrawnId);
    expect(codingWb.independentCoreRecordIds).toContain(expectedReplacementId);

    // Both CSVs include original draws, withdrawals, replacements, reasons, and population_source
    const summaryCsv = exportIndependentCoreAgreementCsv(container, projectId, 'summary');
    const detailCsv = exportIndependentCoreAgreementCsv(container, projectId, 'detail');
    expect(summaryCsv.ok && detailCsv.ok).toBe(true);
    if (summaryCsv.ok && detailCsv.ok) {
      for (const csv of [summaryCsv.value, detailCsv.value]) {
        expect(csv).toContain('population_source');
        expect(csv).toContain('STORED');
        expect(csv).toContain(withdrawnId);
        expect(csv).toContain('WITHDRAWN_INELIGIBLE');
        expect(csv).toContain('replacement for #2');
        expect(csv).toContain('Excluded at Stage 2 (EC-6)');
        expect(csv).toContain(expectedReplacementId);
      }
    }

    // Second round: exclude member #4 -> replacement continues to perm[7]
    excludeAtStage2(container, projectId, drawRes.members[3]!.recordId, 'EC-6');
    const round2 = replaceIneligibleIndependentCoreDraws(container, projectId);
    expect(round2.ok).toBe(true);
    const state2 = loadIndependentCoreCheckState(container, projectId);
    expect(state2.activeCount).toBe(5);
    expect(state2.withdrawnCount).toBe(2);
    expect(state2.members.find((m) => m.sampleOrder === 7)?.recordId).toBe(perm[7]);
    expect(state2.members.find((m) => m.sampleOrder === 7)?.replacesSampleOrder).toBe(4);
  });

  it('continues pre-M5.40 draws with RECONSTRUCTED_VERIFIED when order matches #1-#5, and FALLBACK non-blocking otherwise', () => {
    const { projectId, poolIds, drawRes } = setupProjectWithSample();
    const fullPerm = computeSeededPermutation(poolIds, 'stage4-independent-core');
    if (!fullPerm.ok) throw new Error('Perm failed');

    // Simulate pre-M5.40 audit event without populationRecordIds & post-draw Stage 2 exclusion
    container.sqlite
      .prepare("UPDATE audit_events SET payload_json = json_remove(payload_json, '$.populationRecordIds') WHERE project_id = ? AND event_type = 'SAMPLE_DRAWN'")
      .run(projectId);
    excludeAtStage2(container, projectId, drawRes.members[2]!.recordId, 'EC-6');

    const res = replaceIneligibleIndependentCoreDraws(container, projectId);
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.value.populationSource).toBe('RECONSTRUCTED_VERIFIED');
    const state = loadIndependentCoreCheckState(container, projectId);
    expect(state.members.find((m) => m.sampleOrder === 6)?.recordId).toBe(fullPerm.value[5]);
    expect(state.members.find((m) => m.sampleOrder === 6)?.replacesSampleOrder).toBe(3);
    expect(state.members.find((m) => m.sampleOrder === 6)?.replacementPopulationSource).toBe('RECONSTRUCTED_VERIFIED');
    const sCsv = exportIndependentCoreAgreementCsv(container, projectId, 'summary');
    const dCsv = exportIndependentCoreAgreementCsv(container, projectId, 'detail');
    if (sCsv.ok && dCsv.ok) {
      expect(sCsv.value).toContain('RECONSTRUCTED_VERIFIED');
      expect(dCsv.value).toContain('RECONSTRUCTED_VERIFIED');
    }

    // Second scenario: pre-M5.40 draw where historical permutation no longer matches #1-#5 -> FALLBACK, not blocked
    const setup2 = setupProjectWithSample();
    container.sqlite
      .prepare("UPDATE audit_events SET payload_json = json_remove(payload_json, '$.populationRecordIds') WHERE project_id = ? AND event_type = 'SAMPLE_DRAWN'")
      .run(setup2.projectId);
    insertIncludedPaper(container, setup2.projectId, 'Injected Drift Paper'); // shifts historical pool before sample.createdAt
    excludeAtStage2(container, setup2.projectId, setup2.drawRes.members[0]!.recordId, 'EC-6');
    const fbRes = replaceIneligibleIndependentCoreDraws(container, setup2.projectId);
    expect(fbRes.ok).toBe(true);
    if (fbRes.ok) expect(fbRes.value.populationSource).toBe('FALLBACK');
    const fbState = loadIndependentCoreCheckState(container, setup2.projectId);
    expect(fbState.activeCount).toBe(5);
    expect(fbState.members.find((m) => m.sampleOrder === 6)?.replacementPopulationSource).toBe('FALLBACK');
    const fbEv = container.auditEvents.listByProject(setup2.projectId).find((e) => e.eventType === 'SAMPLE_MEMBER_REPLACED');
    expect(JSON.parse(fbEv!.payloadJson).population_source).toBe('FALLBACK');
    const fbSummary = exportIndependentCoreAgreementCsv(container, setup2.projectId, 'summary');
    const fbDetail = exportIndependentCoreAgreementCsv(container, setup2.projectId, 'detail');
    if (fbSummary.ok && fbDetail.ok) {
      expect(fbSummary.value).toContain('FALLBACK');
      expect(fbDetail.value).toContain('FALLBACK');
    }
  });

  it('tracks unsaved blind core forms per project and record in localStorage', () => {
    const store = new Map<string, string>();
    const session = new Map<string, string>();
    const originalWindow = globalThis.window;
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        localStorage: {
          getItem: (k: string) => store.get(k) ?? null,
          setItem: (k: string, v: string) => store.set(k, v),
          removeItem: (k: string) => store.delete(k),
        },
        sessionStorage: {
          getItem: (k: string) => session.get(k) ?? null,
          setItem: (k: string, v: string) => session.set(k, v),
        },
        dispatchEvent: () => true,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      },
    });
    if (typeof globalThis.CustomEvent === 'undefined') {
      Object.defineProperty(globalThis, 'CustomEvent', {
        configurable: true,
        value: class { constructor(public type: string) {} },
      });
    }
    try {
      setBlindCoreRecordDirty('p1', 'recA', true);
      expect(getUnsavedBlindCoreRecordIds('p1')).toEqual(['recA']);
      setBlindCoreRecordDirty('p1', 'recA', false);
      expect(getUnsavedBlindCoreRecordIds('p1')).toEqual([]);
    } finally {
      Object.defineProperty(globalThis, 'window', { configurable: true, value: originalWindow });
    }
  });
});
