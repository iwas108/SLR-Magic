import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handleExportCodingCsv } from '@/api/coding-handlers';
import { handleExportReport } from '@/api/reporting-handlers';
import { createContainer, type AppContainer } from '@/infra/container';
import { drawIndependentCoreSample } from '../use-cases/independent-core-use-cases';
import { supersedeIndependentCoreSample } from '../use-cases/independent-core-supersession';
import { createProject } from '../use-cases/project-use-cases';
import { buildReplicationBundleArchive } from '../use-cases/replication-bundle-builder';
import { exportRmnSynthesis, getPrismaFlowDiagram } from '../use-cases/reporting-use-cases';
import { generateVerificationPack } from '../use-cases/verification-pack-use-case';
import {
  insertIncludedPaper,
  makeStage4Coding,
  seedFrozenV2Protocol,
  seedStage4BatchCallAndResult,
} from './fixtures/m5-45a-fixtures';

describe('M5.45a Stage 4 exports, PRISMA, Verification Pack & Replication Bundle blindness', () => {
  let tempDir: string;
  let container: AppContainer;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m545a-rep-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      textsDbPath: path.join(tempDir, 'texts.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
  });

  afterEach(() => {
    container.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('redacts locked snowball papers from Coding CSVs, Reporting CSVs, PRISMA, Verification Pack, and Replication Bundle', async () => {
    const p = createProject(container, { name: 'M5.45a Reporting Lock', description: 'Exports' });
    if (!p.ok) throw new Error('project create failed');
    const projectId = p.value.id;
    const { protocolId, codebookVersion } = seedFrozenV2Protocol(container, projectId);

    const dbOld = insertIncludedPaper(container, projectId, 'DB Old', 'S1');
    const dbVis = insertIncludedPaper(container, projectId, 'DB Visible', 'S1');
    const sb1 = insertIncludedPaper(container, projectId, 'Snowball Locked 1', 'BACKWARD_CITATION');
    const sb2 = insertIncludedPaper(container, projectId, 'Snowball Locked 2', 'GS2');
    const preCutoffIso = new Date(2026, 10, 26, 18, 0, 0, 0).toISOString();
    const postCutoffIso = new Date(2026, 10, 27, 12, 0, 0, 0).toISOString();

    container.coding.insertCodingRecord(projectId, makeStage4Coding({ id: 'ai-1', projectId, recordId: dbOld, protocolVersionId: protocolId, codebookVersion, coderType: 'AI', status: 'VALID', latencyR: true, quoteText: 'DBOLD_Q', createdAt: preCutoffIso }));
    container.coding.insertCodingRecord(projectId, makeStage4Coding({ id: 'ai-2', projectId, recordId: dbVis, protocolVersionId: protocolId, codebookVersion, coderType: 'AI', status: 'VALID', latencyR: true, quoteText: 'DBVIS_Q', createdAt: postCutoffIso }));
    container.coding.insertCodingRecord(projectId, makeStage4Coding({ id: 'ai-3', projectId, recordId: sb1, protocolVersionId: protocolId, codebookVersion, coderType: 'AI', status: 'VALID', latencyR: true, quoteText: 'SECRET_SB1_EXPORT_Q', createdAt: postCutoffIso }));
    container.coding.insertCodingRecord(projectId, makeStage4Coding({ id: 'ai-4', projectId, recordId: sb2, protocolVersionId: protocolId, codebookVersion, coderType: 'AI', status: 'VALID', latencyR: true, quoteText: 'SECRET_SB2_EXPORT_Q', createdAt: postCutoffIso }));
    seedStage4BatchCallAndResult({ container, projectId, protocolId, runId: 'run-exp', recordId: sb1, createdAt: postCutoffIso });

    drawIndependentCoreSample(container, { projectId, seed: 'old', targetSize: 1, excludedRecordIds: [dbVis, sb1, sb2] });
    supersedeIndependentCoreSample(container, { projectId, decisionId: 'D38', reason: 'Redraw D38', enablePreDrawLock: true });

    for (const exportType of ['wide', 'long', 'supplement', 'agreement'] as const) {
      const res = await handleExportCodingCsv(projectId, new Request(`http://127.0.0.1/api/projects/${projectId}/coding/export?type=${exportType}`), container);
      expect(res.headers.get('X-SLR-Blind-Locked-Excluded')).toBe('2');
      const text = await res.text();
      expect(text).not.toContain('SECRET_SB1_EXPORT_Q');
      expect(text).not.toContain('SECRET_SB2_EXPORT_Q');
    }

    const qRes = await handleExportReport(projectId, new Request(`http://127.0.0.1/api/projects/${projectId}/reports/export?type=evidence_quotes`), container);
    expect(qRes.headers.get('X-SLR-Blind-Locked-Excluded')).toBe('2');
    const qText = await qRes.text();
    expect(qText).not.toContain('SECRET_SB1_EXPORT_Q');
    expect(qText).not.toContain('SECRET_STAGE_RESULT_QUOTE_SB1');
    expect(qText).toContain('DBVIS_Q');

    const rmn = exportRmnSynthesis(container, projectId);
    expect(rmn.ok).toBe(true);
    if (rmn.ok) {
      expect(rmn.value.csv).not.toContain(sb1);
      expect(rmn.value.csv).toContain(dbVis);
    }

    const prisma = getPrismaFlowDiagram(container, projectId, protocolId);
    expect(prisma.ok).toBe(true);
    if (prisma.ok) expect(prisma.value.metrics.studiesCodedInStage4).toBe(2);

    const pack = generateVerificationPack(container, projectId);
    expect(pack.ok).toBe(true);
    if (pack.ok) {
      expect(pack.value.document.includes.find((i) => i.record_id === sb1)?.stage4).toBeNull();
      expect(pack.value.document.includes.find((i) => i.record_id === sb1)?.stage4_blind_locked).toBe(true);
      expect(pack.value.includesCsv).toContain('BLIND_LOCKED');
    }

    const bundle = await buildReplicationBundleArchive(
      { ...container, renderPrismaSvgToPdf: async () => new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]) },
      projectId
    );
    expect(bundle.ok).toBe(true);
    if (bundle.ok) {
      expect(bundle.value.manifest.counts.codingRecordsOfRecord).toBe(2);
      expect(bundle.value.bundleFiles['evidence_quotes.csv']).not.toContain('SECRET_SB1_EXPORT_Q');
      expect(bundle.value.bundleFiles['coding_wide.csv']).not.toContain('SECRET_SB1_EXPORT_Q');
    }
  });
});
