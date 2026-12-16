import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { createOrUpdateStage3_4PilotSample } from '../use-cases/pilot-sample-use-cases';
import {
  drawIndependentCoreSample,
  exportIndependentCoreAgreementCsv,
  loadIndependentCoreCheckState,
} from '../use-cases/independent-core-use-cases';
import { getValidationWorkbench } from '../use-cases/validation-use-cases';
import { reviewCodingRecord } from '../use-cases/coding-review-use-cases';
import { handleGetCodingWorkbench } from '@/api/coding-handlers';
import { matchExclusionQueries } from '@/domain/validation/independent-core-check';
import type { CodingRecordEntity, Stage4Payload } from '@/domain/coding/types';
import type { CodingWorkbenchData } from '@/ui/screens/coding/types';
import fs from 'node:fs';
import path from 'node:path';

function insertPaper(container: AppContainer, projectId: string, params: {
  title: string;
  authors: string;
  year: number;
}): string {
  const res = createManualRecord(container, projectId, {
    title: params.title,
    authors: params.authors,
    year: String(params.year),
  });
  if (!res.ok || !res.value.recordId) throw new Error(`Failed to create ${params.title}`);
  const id = res.value.recordId;
  const nowIso = container.clock.nowIso();
  for (const stage of ['STAGE_1', 'STAGE_2', 'STAGE_3'] as const) {
    container.screening.insertHumanDecision(projectId, {
      id: `dec-${stage}-${id}`,
      projectId,
      recordId: id,
      stage,
      mode: 'STANDARD',
      sampleId: null,
      decision: 'INCLUDE',
      primaryCode: 'NONE',
      allCodes: [],
      qaScoresJson: null,
      qaTotal: null,
      qaBand: null,
      rationale: `${stage} include`,
      protocolVersionId: null,
      createdAt: nowIso,
    });
  }
  return id;
}

function makeAiRecord(params: {
  id: string;
  projectId: string;
  recordId: string;
  protocolVersionId: string;
  codebookVersion: string;
  latencyR: boolean;
  topology: string;
  tier: string;
}): CodingRecordEntity {
  const payload: Stage4Payload = {
    evidence: [{ id: 'E1', quote: 'Measured on target', location: 'Sec. 4' }],
    fields: {
      topology: { codes: [params.topology], evidence_ids: ['E1'] },
      test_setting: { codes: ['LAB'], evidence_ids: ['E1'] },
      physical_twin_type: { codes: ['REAL'], evidence_ids: ['E1'] },
      hardware_units: {
        status: 'CODED',
        items: [{ unit_id: 'u1', model_verbatim: 'RPi 4', role: 'TWIN_HOST', tier: params.tier, evidence_ids: ['E1'] }],
      },
      runtime_measurements: params.latencyR
        ? {
            status: 'CODED',
            items: [{
              dimension: 'LATENCY', metric_type: 'LAT_STEP', metric_verbatim: 'step latency',
              value: '12', unit: 'ms', measured_on: 'TARGET', phase: 'RUNTIME',
              scope: 'EDGE_LOOP', device_ref: 'u1', location: 'Sec. 4', evidence_ids: ['E1'],
            }],
          }
        : { status: 'NR', items: [] },
    },
  };
  return {
    id: params.id,
    projectId: params.projectId,
    recordId: params.recordId,
    protocolVersionId: params.protocolVersionId,
    coderType: 'AI',
    coderId: 'mock-model',
    codebookVersion: params.codebookVersion,
    codebookSha256: 'sha',
    promptTemplateId: 'stage4_v2',
    promptHash: 'h',
    llmAuditLogId: null,
    payload,
    validation: { status: 'VALID', flags: [], unverifiedQuotes: [] },
    derived: {
      status_LATENCY: params.latencyR ? 'R' : 'N',
      status_MEMORY: 'N', status_ENERGY: 'N', status_THERMAL: 'N',
      status_NETWORK: 'N', status_COMPUTE_UTIL: 'N', status_SIZE_MASS: 'N',
      lowest_twin_tier: params.tier, agri_label: 'Other', hil_flag: false,
    },
    status: 'VALID',
    supersededBy: null,
    createdAt: '2026-01-02T00:00:00Z',
  };
}

describe('INDEPENDENT-CORE-CHECK: sample draw, blind core coding, and core-field agreement', () => {
  let container: AppContainer;

  beforeEach(async () => {
    container = await createContainer({ dbPath: ':memory:' });
  });

  afterEach(() => {
    container.close();
  });

  it('draws n=5 excluding 10 pilot + 5 check papers, isolates INCOMPLETE codings, and computes core-only agreement & CSVs', async () => {
    const projRes = createProject(container, { name: 'Independent Core Check' });
    if (!projRes.ok) throw new Error('Project creation failed');
    const projectId = projRes.value.id;

    const v1 = seedProtocolFromDocs(container, projectId);
    if (!v1.ok) throw new Error('Protocol seed failed');
    freezeProtocol(container, projectId, v1.value.id);
    const codebookV2 = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'docs/codebook_v2_draft.json'), 'utf8'));
    const protoId = 'proto-v2';
    container.protocols.insert(projectId, {
      ...v1.value, id: protoId, parentVersionId: v1.value.id, versionNumber: 2,
      semver: '2.2.0', status: 'FROZEN', codebook: codebookV2, createdAt: '2026-01-01T00:00:00Z', frozenAt: '2026-01-01T00:00:00Z',
    });

    // 10 pilot papers
    const pilotIds: string[] = [];
    for (let i = 1; i <= 10; i++) {
      pilotIds.push(insertPaper(container, projectId, { title: `Pilot Paper ${i}`, authors: `Pilot ${i}`, year: 2025 }));
    }
    expect(createOrUpdateStage3_4PilotSample(container, projectId, { recordIds: pilotIds }).ok).toBe(true);

    // 5 manually excluded sample-check papers + 8 candidate pool papers
    const checkIds = [
      insertPaper(container, projectId, { title: 'Pandey Edge Twin Study', authors: 'Pandey, A.', year: 2026 }),
      insertPaper(container, projectId, { title: 'Kent Embedded Control', authors: 'Kent, B.', year: 2024 }),
      insertPaper(container, projectId, { title: 'Ojo Edge Architecture', authors: 'Ojo, C.', year: 2026 }),
      insertPaper(container, projectId, { title: 'Kafi Autonomous Twin', authors: 'Kafi, D.', year: 2025 }),
      insertPaper(container, projectId, { title: 'Processes in Edge Digital Twins', authors: 'Lee, E.', year: 2026 }),
    ];
    const poolIds: string[] = [];
    for (let i = 1; i <= 8; i++) {
      poolIds.push(insertPaper(container, projectId, { title: `Pool Paper ${i}`, authors: `Author ${i}`, year: 2025 }));
    }

    // Seed valid AI coding on all papers
    for (const [idx, recId] of [...pilotIds, ...checkIds, ...poolIds].entries()) {
      container.coding.insertCodingRecord(projectId, makeAiRecord({
        id: `ai-${recId}`, projectId, recordId: recId, protocolVersionId: protoId, codebookVersion: '2.2.0',
        latencyR: idx % 2 === 0, topology: idx % 2 === 0 ? 'EDGE_ONLY' : 'EDGE_FOG', tier: idx % 2 === 0 ? 'SBC' : 'MCU',
      }));
    }

    const queries = [
      `Pandey 2026 (${checkIds[0]!.slice(-8)})`,
      `Kent 2024 (${checkIds[1]!.slice(-8)})`,
      'Ojo 2026',
      `Kafi 2025 (${checkIds[3]!.slice(-8)})`,
      'Processes 2026',
    ];
    const matchRes = matchExclusionQueries(
      [...checkIds, ...poolIds].map((id, i) => ({
        id, shortId: id.slice(-8),
        title: i < 5 ? ['Pandey Edge Twin Study', 'Kent Embedded Control', 'Ojo Edge Architecture', 'Kafi Autonomous Twin', 'Processes in Edge Digital Twins'][i]! : `Pool Paper ${i}`,
        authors: i < 5 ? ['Pandey, A.', 'Kent, B.', 'Ojo, C.', 'Kafi, D.', 'Lee, E.'][i]! : `Author ${i}`,
        year: i < 5 ? [2026, 2024, 2026, 2025, 2026][i]! : 2025,
        venue: 'Journal',
      })),
      queries
    );
    expect(matchRes.unmatchedQueries).toEqual([]);
    expect(matchRes.matched.map((m) => m.record.id)).toEqual(checkIds);

    const drawRes = drawIndependentCoreSample(container, {
      projectId, seed: 'stage4-independent-core', targetSize: 5, excludedQueries: queries,
    });
    expect(drawRes.ok).toBe(true);
    if (!drawRes.ok) throw new Error('Draw failed');
    expect(drawRes.value.sample.seed).toBe('stage4-independent-core');
    expect(drawRes.value.sample.populationSize).toBe(8);
    expect(drawRes.value.members).toHaveLength(5);
    expect([...drawRes.value.pilotExcludedRecordIds].sort()).toEqual([...pilotIds].sort());
    expect([...drawRes.value.manualExcludedRecordIds].sort()).toEqual([...checkIds].sort());
    for (const m of drawRes.value.members) {
      expect(pilotIds).not.toContain(m.recordId);
      expect(checkIds).not.toContain(m.recordId);
    }

    // Save INCOMPLETE blind core-field codings on all 5 drawn papers (introduce 1 disagreement on member 0)
    drawRes.value.members.forEach((m, idx) => {
      const ai = container.coding.getCurrentByRecordId(projectId, m.recordId, 'AI')!;
      const fields = JSON.parse(JSON.stringify(ai.payload.fields)) as Record<string, unknown>;
      if (idx === 0) {
        fields.topology = { codes: ['EDGE_CLOUD'], evidence_ids: ['E1'] };
        fields.runtime_measurements = { status: 'NR', items: [] };
      }
      const saved = reviewCodingRecord(container, {
        projectId, recordId: m.recordId, payload: { evidence: ai.payload.evidence, fields: fields as Stage4Payload['fields'] },
        reviewerId: 'researcher', protocolVersionId: protoId, codingRole: 'BLIND_CORE_CHECK',
      });
      expect(saved.status).toBe('INCOMPLETE');
    });

    // Coding workbench keeps AI as coding of record, exposes blindHumanRecord & INDEPENDENT_CORE filter
    const wbRes = await handleGetCodingWorkbench(projectId, new Request(`http://127.0.0.1/api/projects/${projectId}/coding`), container);
    const codingWb = (await wbRes.json()) as CodingWorkbenchData;
    expect(codingWb.independentCoreRecordIds).toEqual(drawRes.value.members.map((m) => m.recordId));
    expect(codingWb.filterCounts?.INDEPENDENT_CORE).toBe(5);
    for (const id of codingWb.independentCoreRecordIds ?? []) {
      const item = codingWb.items.find((i) => i.record.id === id)!;
      expect(item.codingRecord?.coderType).toBe('AI');
      expect(item.studyStatus).toBe('AI_ONLY');
      expect(item.blindHumanRecord?.coderType).toBe('HUMAN');
      expect(item.blindHumanRecord?.status).toBe('INCOMPLETE');
    }

    // Validation workbench keeps independentCoreCheck separate from pilot codingCheckReport
    const valWb = getValidationWorkbench(container, projectId);
    expect(valWb.ok).toBe(true);
    if (!valWb.ok) throw new Error('Validation workbench failed');
    expect(valWb.value.codingCheckReport?.totalPapers).toBe(0);

    const checkState = loadIndependentCoreCheckState(container, projectId);
    expect(checkState.manualExcludedRecords.map((r) => r.recordId).sort()).toEqual([...checkIds].sort());
    expect(checkState.report?.pairedPapers).toBe(5);
    const rmnOverall = checkState.report?.metrics.find((m) => m.metricId === 'rmn_overall');
    expect(rmnOverall?.n).toBe(30); // 6 dimensions * 5 papers
    const topoMetric = checkState.report?.metrics.find((m) => m.metricId === 'topology');
    expect(topoMetric?.agreedCount).toBe(4);
    expect(topoMetric?.disagreementsCount).toBe(1);
    expect(checkState.report?.disagreements.some((d) => d.metricId === 'topology')).toBe(true);

    const summaryCsv = exportIndependentCoreAgreementCsv(container, projectId, 'summary');
    expect(summaryCsv.ok).toBe(true);
    if (summaryCsv.ok) expect(summaryCsv.value).toContain('rmn_overall');
    const detailCsv = exportIndependentCoreAgreementCsv(container, projectId, 'detail');
    expect(detailCsv.ok).toBe(true);
    if (detailCsv.ok) expect(detailCsv.value).toContain('twin_host_tier_role');

    // Redraw is blocked once blind human coding has started
    const redrawBlocked = drawIndependentCoreSample(container, { projectId, seed: 'redraw-2', targetSize: 5, allowRedraw: true });
    expect(redrawBlocked.ok).toBe(false);
  });

  it('recognizes pilot papers and DOI in exclusion queries and allows redraw before blind coding starts', async () => {
    const projRes = createProject(container, { name: 'Matcher & Redraw Test' });
    if (!projRes.ok) throw new Error('Project creation failed');
    const projectId = projRes.value.id;

    const pilotId = insertPaper(container, projectId, { title: 'Pilot Chaotic Circuit', authors: 'Kent, B.', year: 2024 });
    expect(createOrUpdateStage3_4PilotSample(container, projectId, { recordIds: [pilotId] }).ok).toBe(true);

    const doiPaperId = insertPaper(container, projectId, { title: 'Greenhouse Ensemble Control', authors: 'Lee, E.', year: 2026 });
    const rec = container.identification.findRecordById(projectId, doiPaperId)!;
    container.identification.updateRecord(projectId, { ...rec, doi: '10.3390/pr14122016' });

    const extraIds: string[] = [];
    for (let i = 1; i <= 5; i++) {
      extraIds.push(insertPaper(container, projectId, { title: `Extra Paper ${i}`, authors: `Author ${i}`, year: 2025 }));
    }
    const v1 = seedProtocolFromDocs(container, projectId);
    if (!v1.ok) throw new Error('Protocol seed failed');
    for (const recId of [pilotId, doiPaperId, ...extraIds]) {
      container.coding.insertCodingRecord(projectId, makeAiRecord({
        id: `ai2-${recId}`, projectId, recordId: recId, protocolVersionId: v1.value.id, codebookVersion: '1.0.0',
        latencyR: true, topology: 'EDGE_ONLY', tier: 'SBC',
      }));
    }

    const res = matchExclusionQueries(
      [{ id: doiPaperId, shortId: doiPaperId.slice(-8), title: 'Greenhouse Ensemble Control', authors: 'Lee, E.', year: 2026, venue: 'Processes', doi: '10.3390/pr14122016' }],
      ['Kent 2024', 'pr14122016'],
      [{ id: pilotId, shortId: pilotId.slice(-8), title: 'Pilot Chaotic Circuit', authors: 'Kent, B.', year: 2024, venue: 'Nat. Commun.' }]
    );
    expect(res.unmatchedQueries).toEqual([]);
    expect(res.alreadyInPilot.map((a) => a.record.id)).toEqual([pilotId]);
    expect(res.matched.map((m) => m.record.id)).toEqual([doiPaperId]);

    const first = drawIndependentCoreSample(container, { projectId, seed: 'seed-1', targetSize: 5, excludedQueries: ['Kent 2024', 'pr14122016'] });
    expect(first.ok).toBe(true);
    const redraw = drawIndependentCoreSample(container, { projectId, seed: 'seed-2', targetSize: 5, excludedQueries: ['Kent 2024', 'pr14122016'], allowRedraw: true });
    expect(redraw.ok).toBe(true);
    expect(loadIndependentCoreCheckState(container, projectId).sample?.seed).toBe('seed-2');
  });
});
