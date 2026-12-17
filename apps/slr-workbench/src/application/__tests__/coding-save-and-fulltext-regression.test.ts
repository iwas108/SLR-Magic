import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handlePostCodingAction } from '@/api/coding-handlers';
import type { CodingRecordEntity, Stage4Payload } from '@/domain/coding/types';
import type { CodebookDef } from '@/domain/coding/validate';
import { createContainer, type AppContainer } from '@/infra/container';
import { CodingFieldsPane } from '@/ui/screens/coding/CodingFieldsPane';
import type { CodingWorkbenchItem } from '@/ui/screens/coding/types';
import { storeFullTextFile } from '../use-cases/fulltext-ingest';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { createSimpleTestPdf } from './fixtures/m4-pdf-fixtures';
import { mockCodebook, mockCodingItem } from './fixtures/rendered-labels-fixtures';

const codebook230 = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../../../docs/codebook_v2_draft.json'), 'utf8')
) as CodebookDef;

async function seedIncludedStudy(params: {
  readonly container: AppContainer;
  readonly projectId: string;
  readonly title: string;
  readonly pages: ReadonlyArray<{ readonly pageNumber: number; readonly textRaw: string }>;
}): Promise<{ readonly recordId: string; readonly fileId: string }> {
  const recRes = createManualRecord(params.container, params.projectId, { title: params.title });
  if (!recRes.ok || !recRes.value.recordId) throw new Error('Failed to create record');
  const recordId = recRes.value.recordId;
  const pdfBytes = await createSimpleTestPdf(params.title, params.pages[0]?.textRaw ?? 'Page 1 body');
  const attachRes = await storeFullTextFile(params.container, {
    projectId: params.projectId,
    recordId,
    fileName: `${recordId}.pdf`,
    relativePath: `pdfs/${params.projectId}/${recordId}.pdf`,
    matchedBy: 'MANUAL',
    source: 'MANUAL',
    rawContent: pdfBytes,
    preExtracted: {
      pageCount: params.pages.length,
      metadataDoi: null,
      pages: [...params.pages],
      extractorVersion: 2,
    },
  });
  if (!attachRes.ok) throw new Error('Failed to attach fulltext');
  const fileId = attachRes.value.file.id;
  params.container.fulltexts.insertFileCheckDecision(params.projectId, {
    id: `fcd-${fileId}`,
    projectId: params.projectId,
    fileId,
    actor: 'HUMAN',
    action: 'CONFIRM',
    note: 'confirmed',
    createdAt: params.container.clock.nowIso(),
  });
  for (const stage of ['STAGE_1', 'STAGE_2', 'STAGE_3'] as const) {
    params.container.screening.insertHumanDecision(params.projectId, {
      id: `dec-${stage}-${recordId}`,
      projectId: params.projectId,
      recordId,
      stage,
      mode: 'STANDARD',
      sampleId: null,
      decision: 'INCLUDE',
      primaryCode: 'NONE',
      allCodes: [],
      qaScoresJson: null,
      qaTotal: null,
      qaBand: null,
      rationale: 'included',
      protocolVersionId: null,
      createdAt: params.container.clock.nowIso(),
    });
  }
  return { recordId, fileId };
}

function makeAiPayloadWithAllMatchTypes(): Stage4Payload {
  const fields: Record<string, unknown> = {};
  for (const f of codebook230.fields) {
    if (f.type === 'item_list') fields[f.id] = { status: 'NR', items: [] };
    else if (f.type === 'measurement') fields[f.id] = { status: 'NR', value: '', unit: '', evidence_ids: [] };
    else fields[f.id] = { codes: [f.codes?.some((c) => c.code === 'NR') ? 'NR' : (f.codes?.[0]?.code ?? 'NR')], evidence_ids: ['E1'] };
  }
  fields['hardware_units'] = {
    status: 'CODED',
    items: [{ unit_id: 'H1', model_verbatim: 'Jetson AGX Orin', tier: 'ACCEL', role: 'TWIN_HOST', evidence_ids: ['E1'] }],
  };
  fields['runtime_measurements'] = {
    status: 'CODED',
    items: [
      {
        dimension: 'LATENCY',
        metric_type: 'LAT_STEP',
        metric_verbatim: 'sub-150 ms latency',
        value: '150',
        unit: 'ms',
        statistic: 'UPPER_BOUND',
        scope: 'END_TO_END',
        measured_on: 'SIMULATED',
        phase: 'RUNTIME',
        device_ref: 'H1',
        configuration: 'Edge',
        deployed: true,
        location: 'Section 3.5.2',
        evidence_ids: ['E1', 'E2', 'E3'],
      },
    ],
    confidence: 'HIGH',
    needs_review: false,
    note: null,
  };
  return {
    evidence: [
      { id: 'E1', quote: 'sub-150 ms latency on page two', location: 'Section 3.5.2', quote_verified: 'NORMALISED', page: 2 },
      { id: 'E2', quote: 'Table 1 row latency 150 ms', location: 'Table 1', quote_verified: 'TABLE_CELLS', page: 3 },
      { id: 'E3', quote: 'Not required quote marker', location: 'Section 1', quote_verified: 'NOT_REQUIRED', page: null },
    ],
    fields: fields as Stage4Payload['fields'],
  };
}

describe('Coding save blocked & error surfacing regression tests', () => {
  let container: AppContainer;

  beforeEach(async () => {
    container = await createContainer({ dbPath: ':memory:' });
  });

  afterEach(() => {
    container.close();
  });

  it('allows saving AI payloads with NORMALISED, TABLE_CELLS, NOT_REQUIRED quotes, SIMULATED+END_TO_END+LAT_STEP edits, preserves page numbers, and leaves stored AI record untouched', async () => {
    const projRes = createProject(container, { name: 'Coding Save Regression' });
    if (!projRes.ok) throw new Error('Project creation failed');
    const projectId = projRes.value.id;
    const seedRes = seedProtocolFromDocs(container, projectId);
    if (!seedRes.ok) throw new Error('Seed failed');
    const proto = seedRes.value;
    container.protocols.insert(projectId, {
      ...proto,
      id: 'pv-230',
      versionNumber: 2,
      semver: '1.4.1',
      status: 'FROZEN',
      codebook: codebook230 as unknown as typeof proto.codebook,
      frozenAt: container.clock.nowIso(),
    });
    freezeProtocol(container, projectId, proto.id);

    const { recordId } = await seedIncludedStudy({
      container,
      projectId,
      title: 'Hybrid Digital Twin Study',
      pages: [
        { pageNumber: 1, textRaw: 'Introduction and background.' },
        { pageNumber: 2, textRaw: 'Measured sub-150 ms latency on page two in simulation.' },
        { pageNumber: 3, textRaw: 'Table 1 summarizes hardware.' },
      ],
    });

    const aiPayload = makeAiPayloadWithAllMatchTypes();
    const aiRecord: CodingRecordEntity = {
      id: 'ai-rec-1',
      projectId,
      recordId,
      protocolVersionId: 'pv-230',
      coderType: 'AI',
      coderId: 'gemini-test',
      codebookVersion: '2.3.0',
      codebookSha256: 'sha',
      promptTemplateId: 'stage4_system',
      promptHash: 'ph',
      llmAuditLogId: null,
      payload: aiPayload,
      validation: { status: 'VALID_WITH_FLAGS', flags: [], unverifiedQuotes: [] },
      derived: {
        status_LATENCY: 'M',
        status_MEMORY: 'N',
        status_ENERGY: 'N',
        status_THERMAL: 'N',
        status_NETWORK: 'N',
        status_COMPUTE_UTIL: 'N',
        status_SIZE_MASS: 'N',
        lowest_twin_tier: 'ACCEL',
        agri_label: 'Non-agricultural',
        hil_flag: false,
      },
      status: 'VALID_WITH_FLAGS',
      supersededBy: null,
      createdAt: '2026-11-20T10:00:00.000Z',
    };
    container.coding.insertCodingRecord(projectId, aiRecord);

    const saveRes = await handlePostCodingAction(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/coding`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'review',
          recordId,
          payload: aiPayload,
          reviewerId: 'researcher',
          protocolVersionId: 'pv-230',
        }),
      }),
      container
    );
    expect(saveRes.status).toBe(200);
    const saved = (await saveRes.json()) as CodingRecordEntity;
    expect(saved.coderType).toBe('HUMAN');
    expect(saved.studyStatus).toBe('VERIFIED');
    expect(saved.payload.evidence[0]?.page).toBe(2);
    expect(saved.payload.evidence[0]?.quote_verified).toBe('EXACT');

    const aiAfter = container.coding.listByRecordId(projectId, recordId).find((r) => r.id === 'ai-rec-1')!;
    expect(aiAfter.payload.evidence.map((e) => e.quote_verified)).toEqual(['NORMALISED', 'TABLE_CELLS', 'NOT_REQUIRED']);
  });

  it('reports exact item and field in 400 validation errors and renders visible save error banner', async () => {
    const projRes = createProject(container, { name: 'Coding Error Surface' });
    if (!projRes.ok) throw new Error('Project creation failed');
    const projectId = projRes.value.id;

    const badRes = await handlePostCodingAction(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/coding`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'review',
          recordId: 'rec-1',
          payload: {
            evidence: [
              { id: 'E1', quote: 'ok', location: 'Sec 1', quote_verified: 'EXACT' },
              { id: 'E2', quote: 'bad', location: 'Sec 2', quote_verified: 'BAD_MATCH_TYPE' },
            ],
            fields: {
              runtime_measurements: {
                status: 'CODED',
                items: [],
                confidence: 'INVALID_CONF',
              },
            },
          },
        }),
      }),
      container
    );
    expect(badRes.status).toBe(400);
    const badBody = (await badRes.json()) as { error: string; validationIssues: Array<{ label: string }> };
    expect(badBody.error).toContain('Evidence #2 (E2) · quote_verified');
    expect(badBody.error).toContain('runtime_measurements · confidence');
    expect(badBody.validationIssues.map((i) => i.label)).toEqual([
      'Evidence #2 (E2) · quote_verified',
      'runtime_measurements · confidence',
    ]);

    const html = renderToString(
      React.createElement(CodingFieldsPane, {
        item: mockCodingItem as unknown as CodingWorkbenchItem,
        codebook: mockCodebook,
        saveError: badBody.error,
      })
    );
    expect(html).toContain('data-testid="coding-save-error-banner"');
    expect(html).toContain('role="alert"');
    expect(html).toContain('Evidence #2 (E2)');
  });
});
