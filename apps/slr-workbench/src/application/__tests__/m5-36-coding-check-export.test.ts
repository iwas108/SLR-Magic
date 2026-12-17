import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { exportStage4PilotAgreementCsv } from '@/application/use-cases/coding-check-export-use-case';
import { createManualRecord } from '@/application/use-cases/manual-and-v1-import-use-cases';
import { createProject } from '@/application/use-cases/project-use-cases';
import {
  freezeProtocol,
  seedProtocolFromDocs,
} from '@/application/use-cases/protocol-use-cases';
import { createContainer, type AppContainer } from '@/infra/container';

describe('M5.36 Stage 4 pilot agreement CSV export', () => {
  let tmpDir: string;
  let container: AppContainer;
  let projectId: string;
  let protocolId: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m5-36-export-'));
    container = await createContainer({
      dbPath: path.join(tmpDir, 'test.sqlite'),
      backupDir: path.join(tmpDir, 'backups'),
    });
    const proj = createProject(container, { name: 'M5.36 Test', description: 'Stage 4 export' });
    if (!proj.ok) throw new Error('Failed to create project');
    projectId = proj.value.id;

    const proto = seedProtocolFromDocs(container, projectId);
    if (!proto.ok) throw new Error('Failed to seed protocol');
    const frozen = freezeProtocol(container, projectId, proto.value.id);
    if (!frozen.ok) throw new Error('Failed to freeze protocol');
    protocolId = frozen.value.id;
  });

  afterEach(() => {
    container.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('exports detail and summary CSVs for paired HUMAN and AI pilot coding records', () => {
    const rec = createManualRecord(container, projectId, {
      title: 'Edge DT Benchmark Study',
      year: '2026',
      doi: '10.1000/m536',
    });
    if (!rec.ok || !rec.value.recordId) throw new Error('Failed to create record');
    const recordId = rec.value.recordId;

    container.validation.insertSampleWithMembers(
      projectId,
      {
        id: 'samp-pilot-1',
        projectId,
        sampleType: 'STAGE3_4_PILOT',
        stage: 'STAGE_3',
        seed: 'stage3-4-pilot-default',
        targetSize: 1,
        populationSize: 1,
        createdAt: '2026-11-04T11:03:50.090Z',
      },
      [
        {
          id: 'mem-1',
          projectId,
          sampleId: 'samp-pilot-1',
          recordId,
          sampleOrder: 1,
          createdAt: '2026-11-04T11:03:50.090Z',
        },
      ]
    );

    container.coding.insertCodingRecord(projectId, {
      id: 'hum-coding-1',
      projectId,
      recordId,
      coderType: 'HUMAN',
      coderId: 'researcher-1',
      protocolVersionId: protocolId,
      codebookVersion: '2.3.0',
      codebookSha256: 'sha256-test',
      promptTemplateId: 'stage4-v2',
      promptHash: 'prompt-hash-test',
      llmAuditLogId: null,
      validation: { status: 'VALID', flags: [], unverifiedQuotes: [] },
      payload: {
        codebook_version: '2.3.0',
        record_id: recordId,
        fields: {
          topology: { codes: ['EDGE_CLOUD'], status: 'CODED' },
          protocols: { items: [{ name_verbatim: 'MQTT', layer: 'APPLICATION', evidence_ids: [] }], status: 'CODED' },
        },
        evidence: [],
      },
      derived: {
        status_LATENCY: 'N',
        status_MEMORY: 'N',
        status_ENERGY: 'N',
        status_THERMAL: 'N',
        status_NETWORK: 'N',
        status_COMPUTE_UTIL: 'N',
        status_SIZE_MASS: 'N',
        lowest_twin_tier: 'NR',
        agri_label: '',
        hil_flag: false,
      },
      status: 'VALID',
      supersededBy: null,
      createdAt: '2026-11-20T17:00:00.000Z',
    });

    container.coding.insertCodingRecord(projectId, {
      id: 'ai-coding-1',
      projectId,
      recordId,
      coderType: 'AI',
      coderId: 'gemini-4-argon',
      protocolVersionId: protocolId,
      codebookVersion: '2.3.0',
      codebookSha256: 'sha256-test',
      promptTemplateId: 'stage4-v2',
      promptHash: 'prompt-hash-test',
      llmAuditLogId: null,
      validation: { status: 'VALID', flags: [], unverifiedQuotes: [] },
      payload: {
        codebook_version: '2.3.0',
        record_id: recordId,
        fields: {
          topology: { codes: ['EDGE_CLOUD'], status: 'CODED' },
          protocols: { items: [{ name_verbatim: 'MQTT', layer: 'TRANSPORT', evidence_ids: [] }], status: 'CODED' },
        },
        evidence: [],
      },
      derived: {
        status_LATENCY: 'N',
        status_MEMORY: 'N',
        status_ENERGY: 'N',
        status_THERMAL: 'N',
        status_NETWORK: 'N',
        status_COMPUTE_UTIL: 'N',
        status_SIZE_MASS: 'N',
        lowest_twin_tier: 'NR',
        agri_label: '',
        hil_flag: false,
      },
      status: 'VALID',
      supersededBy: null,
      createdAt: '2026-11-21T15:00:00.000Z',
    });

    const detailRes = exportStage4PilotAgreementCsv(container, projectId, 'detail');
    expect(detailRes.ok).toBe(true);
    if (!detailRes.ok) return;
    expect(detailRes.value).toContain('hum-coding-1,2026-11-20T17:00:00.000Z,ai-coding-1,2026-11-21T15:00:00.000Z');
    expect(detailRes.value).toContain('Edge DT Benchmark Study');
    expect(detailRes.value).toContain('unmatched_human_only');
    expect(detailRes.value).toContain('unmatched_ai_only');

    const summaryRes = exportStage4PilotAgreementCsv(container, projectId, 'summary');
    expect(summaryRes.ok).toBe(true);
    if (!summaryRes.ok) return;
    expect(summaryRes.value).toContain('field_id,field_label,section,field_type,n,papers_agreed,unit_type,agreement_rate,agreement_pct,cohens_kappa,kappa_method,prevalence,corrections_count,strict_papers_agreed,strict_agreement_rate,strict_agreement_pct,strict_corrections_count,status');
    expect(summaryRes.value).toContain('topology,');
    expect(summaryRes.value).toContain('protocols,');
  });
});
