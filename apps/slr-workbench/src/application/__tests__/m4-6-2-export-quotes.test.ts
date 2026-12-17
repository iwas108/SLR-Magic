import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { STAGE1_CRITERION_KEYS } from '@/domain/screening/stage1-validator';
import { STAGE2_CRITERION_KEYS } from '@/domain/screening/stage2-validator';
import {
  mapCriterionKeyToExclusionCode,
  type Stage1Payload,
  type Stage2Payload,
} from '@/domain/screening/types';
import { createSimpleTestPdf } from './fixtures/m4-pdf-fixtures';
import { attachManualFullText } from '../use-cases/fulltext-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { executeStage1RunStep } from '../use-cases/run-executor-use-cases';
import { startStage1Run } from '../use-cases/run-use-cases';
import {
  createStageDecisionsExportStream,
  getStageDecisionsCsvHeaders,
} from '../use-cases/stage-decisions-export-use-cases';
import { parseRfc4180Csv } from '@/domain/identification/csv-parser';

async function readStreamToText(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) chunks.push(value);
  }
  const totalBytes = chunks.reduce((sum, c) => sum + c.byteLength, 0);
  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder('utf-8').decode(merged);
}

describe('M4.6.2 Export Quote Columns & Stored QuoteChecks Alignment', () => {
  let tempDir: string;
  let container: AppContainer;
  let projectId: string;
  let frozenProtocolId: string;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m462-quotes-'));
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
    const projRes = createProject(container, {
      name: 'M4.6.2 Export Quote Verification',
      description: 'Verifies CSV export quote columns against stored stage_results.quote_checks_json',
    });
    if (!projRes.ok) throw new Error('Failed to create project');
    projectId = projRes.value.id;

    const seedRes = seedProtocolFromDocs(container, projectId);
    if (!seedRes.ok) throw new Error('Failed to seed protocol');
    const frzRes = freezeProtocol(container, projectId, seedRes.value.id);
    if (!frzRes.ok) throw new Error('Failed to freeze protocol');
    frozenProtocolId = frzRes.value.id;
  });

  afterEach(() => {
    container.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('exports Stage 1 and Stage 2 quote_verified and match_type columns matching stored quoteChecks for every criterion', { timeout: 30000 }, async () => {
    // 1. Create 4 canonical records covering INCLUDE (all NOT_REQUIRED), EXCLUDE EC-1 (EXACT), EXCLUDE EC-2 (UNVERIFIED), EXCLUDE EC-3 (EXACT)
    const rInc = createManualRecord(container, projectId, {
      title: 'Edge Digital Twin for Greenhouse Irrigation Control on STM32',
      authors: 'Suranata, A.',
      year: '2025',
      doi: '10.1109/JPROC.2026.001',
      venue: 'IEEE Proc',
      abstract:
        'We present an executable state-estimation digital twin and MPC controller on an STM32H743 microcontroller.',
    });
    const rEc1 = createManualRecord(container, projectId, {
      title: 'A Systematic Review of Edge Digital Twins in Manufacturing',
      authors: 'Lee, K.',
      year: '2025',
      doi: '10.1109/SURV.2025.002',
      venue: 'IEEE Surveys',
      abstract:
        'This systematic review synthesizes literature on industrial digital twins across edge computing architectures.',
    });
    const rEc2Unverified = createManualRecord(container, projectId, {
      title: 'Edge Digital Twin with Simulated Unverified Quote',
      authors: 'Gomez, M.',
      year: '2025',
      doi: '10.1109/UNV.2025.003',
      venue: 'IEEE IoT',
      abstract:
        'We evaluate a real-time digital twin on an embedded processor [SIMULATE_UNVERIFIED_QUOTE] with physical sensors.',
    });
    const rInc2 = createManualRecord(container, projectId, {
      title: 'Thermal State Observer for Induction Motor on Raspberry Pi',
      authors: 'Patel, R.',
      year: '2025',
      doi: '10.1016/j.compag.2025.109',
      venue: 'Comp Electron Agric',
      abstract:
        'We design a real-time thermal state observer for induction motors on a Raspberry Pi 4 with physical thermocouple feedback.',
    });
    if (!rInc.ok || !rEc1.ok || !rEc2Unverified.ok || !rInc2.ok) {
      throw new Error('Failed to create records');
    }

    // 2. Run Mock Stage 1 through the real use cases
    const s1Run = await startStage1Run(container, projectId, {
      protocolVersionId: frozenProtocolId,
      stage: 'STAGE_1',
      runKind: 'PILOT',
      targetScope: 'ALL_UNSCREENED',
      provider: 'MOCK',
      modelId: 'mock-stage1',
      thinkingLevel: 'LOW',
      concurrency: 2,
      minDelayMs: 0,
      budgetCapUsd: 0,
    });
    expect(s1Run.ok).toBe(true);
    if (!s1Run.ok) return;
    const step1 = await executeStage1RunStep(container, projectId, s1Run.value.id, 10);
    expect(step1.ok && step1.value.run.status).toBe('COMPLETED');

    const storedS1Results = container.screening.listStageResults(
      projectId,
      'STAGE_1',
      frozenProtocolId
    );
    expect(storedS1Results.length).toBe(4);

    // 3. Export Stage 1 CSV and compare every row's ec1..ec3 columns against stored StageResult.quoteChecks
    const s1CsvText = await readStreamToText(
      createStageDecisionsExportStream(container, projectId, 'STAGE_1', frozenProtocolId)
    );
    const s1Parsed = parseRfc4180Csv(s1CsvText);
    expect(s1Parsed.headers).toEqual(getStageDecisionsCsvHeaders('STAGE_1'));
    expect(s1Parsed.rows.length).toBe(4);

    for (const stored of storedS1Results) {
      const rowObj = s1Parsed.rows.find((r) => r['record_id'] === stored.recordId);
      expect(rowObj).toBeDefined();
      if (!rowObj) continue;

      const payload = stored.payload as Stage1Payload;
      for (const critKey of STAGE1_CRITERION_KEYS) {
        const prefix = critKey.toLowerCase();
        const code = mapCriterionKeyToExclusionCode(critKey);
        const critAssessment = payload.criteria[critKey]!;
        const storedCheck = stored.quoteChecks.find((qc) => qc.criterionCode === code);
        expect(storedCheck).toBeDefined();

        expect(rowObj[`${prefix}_status`]).toBe(critAssessment.status);
        expect(rowObj[`${prefix}_quote`]).toBe(critAssessment.quote);
        expect(rowObj[`${prefix}_reasoning`]).toBe(critAssessment.reasoning);

        if (storedCheck!.matchType === 'NOT_REQUIRED') {
          expect(rowObj[`${prefix}_quote_verified`]).toBe('not_required');
          expect(rowObj[`${prefix}_match_type`]).toBe('NOT_REQUIRED');
        } else {
          expect(rowObj[`${prefix}_quote_verified`]).toBe(String(storedCheck!.quoteVerified));
          expect(rowObj[`${prefix}_match_type`]).toBe(storedCheck!.matchType);
        }
      }
    }

    // Explicitly verify the 3 distinct cases in Stage 1:
    // - rInc: EC1, EC2, EC3 are all NOT_REQUIRED
    // - rEc1: EC1 is EXACT ('true'), EC2 & EC3 are NOT_REQUIRED
    // - rEc2Unverified: EC2 is UNVERIFIED ('false')
    const ec1Row = s1Parsed.rows.find((r) => r['record_id'] === rEc1.value.recordId)!;
    expect(ec1Row['ec1_quote_verified']).toBe('true');
    expect(ec1Row['ec1_match_type']).toBe('EXACT');
    expect(ec1Row['ec2_quote_verified']).toBe('not_required');
    expect(ec1Row['ec2_match_type']).toBe('NOT_REQUIRED');

    const unvRow = s1Parsed.rows.find((r) => r['record_id'] === rEc2Unverified.value.recordId)!;
    expect(unvRow['ec2_quote_verified']).toBe('false');
    expect(unvRow['ec2_match_type']).toBe('UNVERIFIED');

    // 4. Attach PDFs to the 2 Stage 1 INCLUDE records and run Mock Stage 2 through the real use cases
    const pdf1 = await createSimpleTestPdf(
      'Edge Digital Twin for Greenhouse Irrigation Control on STM32',
      'The embedded twin executes on an STM32H743ZI dual-core microcontroller. High-resolution on-chip DWT cycle counters measured execution times.'
    );
    await attachManualFullText(container, projectId, {
      recordId: rInc.value.recordId!,
      fileName: 'inc1.pdf',
      rawContent: pdf1,
    });

    const pdf2 = await createSimpleTestPdf(
      'Thermal State Observer for Induction Motor',
      'Evaluated in offline batch dataset replay mode [SIMULATE_STAGE2_UNVERIFIED_QUOTE].'
    );
    await attachManualFullText(container, projectId, {
      recordId: rInc2.value.recordId!,
      fileName: 'inc2.pdf',
      rawContent: pdf2,
    });

    const s2Run = await startStage1Run(container, projectId, {
      protocolVersionId: frozenProtocolId,
      stage: 'STAGE_2',
      runKind: 'PILOT',
      targetScope: 'ALL_UNSCREENED',
      provider: 'MOCK',
      modelId: 'mock-stage2',
      thinkingLevel: 'LOW',
      concurrency: 2,
      minDelayMs: 0,
      budgetCapUsd: 0,
    });
    expect(s2Run.ok).toBe(true);
    if (!s2Run.ok) return;
    const step2 = await executeStage1RunStep(container, projectId, s2Run.value.id, 10);
    expect(step2.ok && step2.value.run.status).toBe('COMPLETED');

    const storedS2Results = container.screening.listStageResults(
      projectId,
      'STAGE_2',
      frozenProtocolId
    );
    expect(storedS2Results.length).toBe(2);

    // 5. Export Stage 2 CSV and verify EC-1, EC-4 .. EC-9 columns against stored StageResult.quoteChecks
    const s2CsvText = await readStreamToText(
      createStageDecisionsExportStream(container, projectId, 'STAGE_2', frozenProtocolId)
    );
    const s2Parsed = parseRfc4180Csv(s2CsvText);
    expect(s2Parsed.headers).toEqual(getStageDecisionsCsvHeaders('STAGE_2'));
    expect(s2Parsed.rows.length).toBe(2);

    for (const stored of storedS2Results) {
      const rowObj = s2Parsed.rows.find((r) => r['record_id'] === stored.recordId);
      expect(rowObj).toBeDefined();
      if (!rowObj) continue;

      const payload = stored.payload as Stage2Payload;
      for (const critKey of STAGE2_CRITERION_KEYS) {
        const prefix = critKey.toLowerCase();
        const code = mapCriterionKeyToExclusionCode(critKey);
        const critAssessment = payload.criteria[critKey]!;
        const matchingChecks = stored.quoteChecks.filter((qc) => qc.criterionCode === code);
        expect(matchingChecks.length).toBeGreaterThan(0);

        expect(rowObj[`${prefix}_status`]).toBe(critAssessment.status);
        expect(rowObj[`${prefix}_quote`]).toBe(
          critAssessment.quotes.map((q) => q.quote).join(' | ')
        );
        expect(rowObj[`${prefix}_reasoning`]).toBe(critAssessment.reasoning);

        const allNotRequired = matchingChecks.every((qc) => qc.matchType === 'NOT_REQUIRED');
        if (allNotRequired) {
          expect(rowObj[`${prefix}_quote_verified`]).toBe('not_required');
          expect(rowObj[`${prefix}_match_type`]).toBe('NOT_REQUIRED');
        } else {
          const allVerified = matchingChecks.every((qc) => qc.quoteVerified);
          const rep = matchingChecks.find((qc) => !qc.quoteVerified) ?? matchingChecks[0]!;
          expect(rowObj[`${prefix}_quote_verified`]).toBe(String(allVerified));
          expect(rowObj[`${prefix}_match_type`]).toBe(rep.matchType);
        }
      }
    }

    // 6. Verify reporting repository quote readers (Item 3 fixes) also read stored quoteChecks
    const screeningLong = container.reporting.getScreeningLongData(projectId);
    const ec1LongRow = screeningLong.find((r) => r.recordId === rEc1.value.recordId);
    expect(ec1LongRow?.stage1Quote).toBeTruthy();

    const evidenceQuotes = container.reporting.getEvidenceQuotesData(projectId);
    expect(evidenceQuotes.length).toBeGreaterThan(0);
    expect(
      evidenceQuotes.some(
        (q) => q.recordId === rEc1.value.recordId && q.criterionOrField === 'EC-1'
      )
    ).toBe(true);
  });
});
