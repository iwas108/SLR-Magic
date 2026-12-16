import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { createContainer } from '@/infra/container';
import { loadCodingOfRecordDataset } from '../use-cases/coding-record-dataset';
import { clearRecordJourneyCache } from '../use-cases/record-journey-cache';
import { getJourneyFlow, listJourneyRecords } from '../use-cases/record-journey-use-case';
import { clearReportingReadCache } from '../use-cases/reporting-read-cache';
import { getReportsSummary } from '../use-cases/reporting-summary-use-case';
import { getPrismaFlowDiagram } from '../use-cases/reporting-use-cases';
import { clearReviewExplorerCache } from '../use-cases/review-explorer-cache';
import { buildReviewExplorerExport, estimateReviewExplorerMeta } from '../use-cases/review-explorer-use-case';
import { clearTwinAnatomyCache } from '../use-cases/twin-anatomy-cache';
import { getTwinAnatomyScenes } from '../use-cases/twin-anatomy-use-case';

describe('M5.55 5,000-record scale parity, cache invalidation, and latency', () => {
  it('maintains 100% bulk/cache parity, invalidates on mutation, and meets 5k latency budgets', async () => {
    clearRecordJourneyCache();
    clearReportingReadCache();
    clearReviewExplorerCache();
    clearTwinAnatomyCache();

    const container = await createContainer({ dbPath: ':memory:' });
    const { sqlite } = container;
    const projectId = 'proj-5k';
    const pvId = 'pv-5k';
    const ts = '2026-12-05T12:00:00Z';

    try {
      const codebookPath = path.resolve(process.cwd(), 'docs/codebook_v2_draft.json');
      const protocolPayload = fs.readFileSync(
        fs.existsSync(codebookPath) ? codebookPath : path.resolve(process.cwd(), '../docs/codebook_v2_draft.json'),
        'utf8'
      );
      const promptsPayload = JSON.stringify({
        stage1: { systemPrompt: 's1', userPrompt: 'u1' },
        stage2: { systemPrompt: 's2', userPrompt: 'u2' },
        stage3: { systemPrompt: 's3', userPrompt: 'u3' },
        stage4: { systemPrompt: 's4', userPrompt: 'u4' },
      });
      const schemasPayload = JSON.stringify({
        stage1: { type: 'object' },
        stage2: { type: 'object' },
        stage3: { type: 'object' },
        stage4: { type: 'object' },
      });
      sqlite.transaction(() => {
        sqlite.prepare(
          `INSERT INTO projects (id, name, description, created_at, updated_at) VALUES (?, 'Scale 5K', 'Bench', ?, ?)`
        ).run(projectId, ts, ts);
        sqlite.prepare(
          `INSERT INTO protocol_versions (id, project_id, version_number, semver, status, criteria_json, prompts_json, schemas_json, codebook_json, qa_thresholds_json, stage_settings_snapshot_json, content_sha256, created_at, frozen_at)
           VALUES (?, ?, 1, '1.0.0', 'FROZEN', '[]', ?, ?, ?, '{"high":6,"moderate":4}', '{}', 'sha-pv-5k', ?, ?)`
        ).run(pvId, projectId, promptsPayload, schemasPayload, protocolPayload, ts, ts);
        sqlite.prepare(
          `INSERT INTO searches (id, project_id, source_db, search_arm, prisma_column, platform_interface, search_date, search_string, filters, hits_reported, notes, created_at)
           VALUES ('srch-1', ?, 'Scopus', 'S1', 'DATABASES', 'API', '2026-12-01', 'twin', '', 5000, '', ?)`
        ).run(projectId, ts);
        sqlite.prepare(
          `INSERT INTO import_batches (id, project_id, search_id, format, file_name, file_sha256, rows_in_file, rows_invalid, rows_dup_within_file, rows_dup_existing, rows_inserted, automation_removed_count, automation_removed_reason, other_removed_count, other_removed_reason, notes, is_legacy, created_at)
           VALUES ('batch-1', ?, 'srch-1', 'CSV', '5k.csv', 'sha-batch', 5000, 0, 0, 0, 5000, 0, '', 0, '', '', 0, ?)`
        ).run(projectId, ts);

        for (const [runId, stage] of [['run-s1', 'STAGE_1'], ['run-s2', 'STAGE_2'], ['run-s3', 'STAGE_3']] as const) {
          sqlite.prepare(
            `INSERT INTO runs (id, project_id, protocol_version_id, stage, run_kind, provider, model_id, thinking_level, concurrency, min_delay_ms, budget_cap_usd, status, total_jobs, completed_jobs, failed_jobs, prompt_sha256, schema_sha256, created_at)
             VALUES (?, ?, ?, ?, 'PRODUCTION', 'MOCK', 'mock', 'LOW', 1, 0, 10, 'COMPLETED', 1, 1, 0, 'p', 's', ?)`
          ).run(runId, projectId, pvId, stage, ts);
        }

        const insRec = sqlite.prepare(
          `INSERT INTO records (id, project_id, canonical_into_id, primary_study_record_id, title, title_norm, abstract, authors, year, doi, doi_norm, author_keywords, index_terms, venue, document_type, db_record_id, citation_count, created_at, updated_at)
           VALUES (?, ?, ?, NULL, ?, ?, 'Long abstract text omitted on list views', 'Author, A.', 2026, ?, ?, '', '', 'IEEE', 'Article', ?, 1, ?, ?)`
        );
        const insSrcRow = sqlite.prepare(
          `INSERT INTO source_rows (id, project_id, batch_id, row_index, db_record_id, raw_doi, raw_title, raw_year, raw_authors, raw_row_json, created_at)
           VALUES (?, ?, 'batch-1', ?, ?, ?, ?, '2026', 'Author, A.', '{}', ?)`
        );
        const insRecSrc = sqlite.prepare(
          `INSERT INTO record_sources (id, project_id, batch_id, source_row_id, record_id, status, matched_by, created_at)
           VALUES (?, ?, 'batch-1', ?, ?, 'PRIMARY', 'DOI', ?)`
        );
        const insSr = sqlite.prepare(
          `INSERT INTO stage_results (id, project_id, run_id, llm_call_id, record_id, stage, payload_json, derived_json, decision, primary_code, all_codes_json, qa_total, qa_band, needs_human, quote_checks_json, outcome_status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, '{}', ?, ?, '[]', ?, ?, 0, ?, 'ASSESSED', ?)`
        );
        const insHum = sqlite.prepare(
          `INSERT INTO human_decisions (id, project_id, protocol_version_id, record_id, stage, mode, decision, primary_code, all_codes_json, qa_total, qa_band, rationale, created_at)
           VALUES (?, ?, ?, ?, ?, 'STANDARD', ?, ?, '[]', ?, ?, 'Verified', ?)`
        );
        const insFile = sqlite.prepare(
          `INSERT INTO files (id, project_id, record_id, relative_path, file_name, file_sha256, size_bytes, page_count, matched_by, created_at)
           VALUES (?, ?, ?, 'a.pdf', 'a.pdf', 'sha-f', 1000, 8, 'DOI', ?)`
        );
        const insRet = sqlite.prepare(
          `INSERT INTO retrieval_events (id, project_id, record_id, status, source, detail_json, created_at)
           VALUES (?, ?, ?, 'RETRIEVED', 'LOCAL', '{}', ?)`
        );
        const insCoding = sqlite.prepare(
          `INSERT INTO coding_records (id, project_id, record_id, protocol_version_id, coder_type, coder_id, codebook_version, codebook_sha256, prompt_template_id, prompt_hash, llm_audit_log_id, payload_json, validation_json, derived_json, status, coding_role, superseded_by, created_at)
           VALUES (?, ?, ?, ?, 'HUMAN', 'h1', '2.3.0', 'sha', 'tpl', 'ph', 'log', ?, '{"valid":true,"flags":[]}', ?, 'VALID', 'FULL_REVIEW', NULL, ?)`
        );
        const insAudit = sqlite.prepare(
          `INSERT INTO audit_events (id, project_id, event_type, entity_type, entity_id, payload_json, created_at)
           VALUES (?, ?, 'RECORD_IMPORTED', 'record', ?, '{}', ?)`
        );

        const qcJson = JSON.stringify([{ criterionCode: 'EC-1', quote: 'Sample quote from paper.', page: 1, matchType: 'EXACT' }]);
        const codingPayload = JSON.stringify({
          fields: { topology: { status: 'CODED', codes: ['EDGE_ONLY'], evidence_ids: [] }, hardware_units: { status: 'CODED', items: [], evidence_ids: [] } },
          evidence: [], notes: '',
        });
        const codingDerived = JSON.stringify({
          status_LATENCY: 'R', status_MEMORY: 'R', status_ENERGY: 'R',
          status_THERMAL: 'N', status_NETWORK: 'N', status_COMPUTE_UTIL: 'N', status_SIZE_MASS: 'N',
        });

        for (let i = 1; i <= 5000; i++) {
          const id = `rec-${String(i).padStart(4, '0')}`;
          const canonicalInto = i > 4500 ? 'rec-0001' : null;
          const title = `Edge Twin Study ${String(i).padStart(4, '0')}`;
          insRec.run(id, projectId, canonicalInto, title, title.toLowerCase(), `10.1000/${id}`, `10.1000/${id}`, id, ts, ts);
          insSrcRow.run(`sr-${i}`, projectId, i, id, `10.1000/${id}`, title, ts);
          insRecSrc.run(`rs-${i}`, projectId, `sr-${i}`, id, ts);
          insAudit.run(`aud-${i}`, projectId, id, ts);
        }
        for (const [runId, stage] of [['run-s1', 'STAGE_1'], ['run-s2', 'STAGE_2'], ['run-s3', 'STAGE_3']] as const) {
          sqlite.prepare(
            `INSERT INTO jobs (id, project_id, run_id, record_id, status, created_at, updated_at) VALUES (?, ?, ?, 'rec-0001', 'SUCCEEDED', ?, ?)`
          ).run(`job-${stage}`, projectId, runId, ts, ts);
          sqlite.prepare(
            `INSERT INTO llm_calls (id, project_id, run_id, job_id, record_id, attempt_number, provider, model_id, thinking_level, request_hash, raw_response_text, input_tokens, output_tokens, cost_usd, duration_ms, created_at)
             VALUES (?, ?, ?, ?, 'rec-0001', 1, 'MOCK', 'mock', 'LOW', 'rh', '{}', 1, 1, 0, 1, ?)`
          ).run(`call-${stage}`, projectId, runId, `job-${stage}`, ts);
        }
        for (let i = 1; i <= 4500; i++) {
          const id = `rec-${String(i).padStart(4, '0')}`;

          const s1Include = i <= 1500;
          insSr.run(`sr1-${i}`, projectId, 'run-s1', 'call-STAGE_1', id, 'STAGE_1', '{}', s1Include ? 'INCLUDE' : 'EXCLUDE', s1Include ? 'NONE' : 'EC-3', null, null, qcJson, ts);
          if (!s1Include) continue;

          insFile.run(`file-${i}`, projectId, id, ts);
          insRet.run(`ret-${i}`, projectId, id, ts);
          const s2Include = i <= 100;
          insSr.run(`sr2-${i}`, projectId, 'run-s2', 'call-STAGE_2', id, 'STAGE_2', '{}', s2Include ? 'INCLUDE' : 'EXCLUDE', s2Include ? 'NONE' : 'EC-5', null, null, '[]', ts);
          insHum.run(`hum2-${i}`, projectId, pvId, id, 'STAGE_2', s2Include ? 'INCLUDE' : 'EXCLUDE', s2Include ? 'NONE' : 'EC-5', null, null, ts);
          if (!s2Include) continue;

          insSr.run(`sr3-${i}`, projectId, 'run-s3', 'call-STAGE_3', id, 'STAGE_3', '{}', 'INCLUDE', 'NONE', 7, 'HIGH', '[]', ts);
          insHum.run(`hum3-${i}`, projectId, pvId, id, 'STAGE_3', 'INCLUDE', 'NONE', 7, 'HIGH', ts);
          if (i <= 51) {
            insCoding.run(`cod-${i}`, projectId, id, pvId, codingPayload, codingDerived, ts);
          }
        }
        sqlite.prepare(
          `INSERT INTO samples (id, project_id, sample_type, stage, seed, target_size, population_size, pool_scope, created_at)
           VALUES ('samp-d38', ?, 'STAGE4_INDEPENDENT_CORE', 'STAGE_4', 'seed', 1, 50, 'ALL_ELIGIBLE', ?)`
        ).run(projectId, ts);
        sqlite.prepare(
          `INSERT INTO sample_members (id, project_id, sample_id, record_id, sample_order, created_at)
           VALUES ('sm-d38', ?, 'samp-d38', 'rec-0051', 1, ?)`
        ).run(projectId, ts);
      })();

      // 1. Bulk vs Single-Record Journey Detail parity
      const sampleIds = ['rec-0001', 'rec-0051', 'rec-0120', 'rec-2000', 'rec-4600'];
      const bulkMap = container.journey.listRecordJourneyRawDetailsBulk!(projectId, sampleIds, pvId);
      for (const sid of sampleIds) {
        const single = container.journey.getRecordJourneyRawDetail(projectId, sid, pvId);
        const bulk = bulkMap.get(sid);
        expect(bulk).toEqual(single);
      }

      // 1b. Bulk source rows DTO parity (must not leak rawYearRaw)
      const bulkSources = container.journey.listAllJourneySourceRowsBulk!(projectId);
      const pagedSources = container.journey.listJourneySourceRows(projectId, { page: 1, pageSize: 50 });
      expect(bulkSources.length).toBe(5000);
      expect(bulkSources[0]).toEqual(pagedSources.items[0]);
      expect('rawYearRaw' in (bulkSources[0] as unknown as Record<string, unknown>)).toBe(false);

      // 1c. Targeted loadCodingOfRecordDataset parity against full fallback
      const targetedDs = loadCodingOfRecordDataset(container, projectId, pvId);
      const fallbackDs = loadCodingOfRecordDataset(
        {
          ...container,
          identification: Object.assign(
            Object.create(Object.getPrototypeOf(container.identification)),
            container.identification,
            { listRecordsByIds: undefined, listCompanionRecordsByPrimaryIds: undefined }
          ),
          screening: Object.assign(
            Object.create(Object.getPrototypeOf(container.screening)),
            container.screening,
            { listStageResultsSummaryForRecords: undefined, listHumanDecisionsForRecords: undefined }
          ),
        },
        projectId,
        pvId
      );
      expect(targetedDs.items.map((it) => it.recordId)).toEqual(fallbackDs.items.map((it) => it.recordId));
      expect(targetedDs.exportRecords).toEqual(fallbackDs.exportRecords);

      // 2. Record Journey warm search latency & cache invalidation
      const flowRes = getJourneyFlow(container, projectId, { protocolVersionId: pvId });
      expect(flowRes.ok).toBe(true);
      const tSearch0 = performance.now();
      const searchRes = listJourneyRecords(container, projectId, { protocolVersionId: pvId, q: 'Study 0042' });
      const searchMs = performance.now() - tSearch0;
      expect(searchRes.ok && searchRes.value.items.length).toBe(1);
      expect(searchMs).toBeLessThan(150);

      // 3. Reports meta & Twin Anatomy warm latency + mutation invalidation
      const tMeta0 = performance.now();
      const metaRes = estimateReviewExplorerMeta(container, projectId, { variant: 'light', protocolVersionId: pvId });
      const metaMs = performance.now() - tMeta0;
      expect(metaRes.ok && metaRes.value.recordCount).toBe(5000);
      expect(metaMs).toBeLessThan(500);
      const tMetaWarm0 = performance.now();
      const metaWarmRes = estimateReviewExplorerMeta(container, projectId, { variant: 'light', protocolVersionId: pvId });
      const metaWarmMs = performance.now() - tMetaWarm0;
      expect(metaWarmRes.ok && metaWarmRes.value.recordCount).toBe(5000);
      expect(metaWarmMs).toBeLessThan(100);

      const sum1 = getReportsSummary(container, projectId, pvId);
      const prisma1 = getPrismaFlowDiagram(container, projectId, pvId);
      expect(sum1.ok && prisma1.ok).toBe(true);

      const anatCold = getTwinAnatomyScenes(container, projectId, { protocolVersionId: pvId });
      expect(anatCold.ok && anatCold.value.scenes.length).toBe(50);
      const tAnat0 = performance.now();
      const anatWarm = getTwinAnatomyScenes(container, projectId, { protocolVersionId: pvId });
      const anatWarmMs = performance.now() - tAnat0;
      expect(anatWarm.ok && anatWarm.value).toEqual(anatCold.ok ? anatCold.value : null);
      expect(anatWarmMs).toBeLessThan(50);

      // 4. Single-HTML light & full export latency + gunzip integrity at 5,000 records
      const tExp0 = performance.now();
      const expRes = await buildReviewExplorerExport(container, projectId, { variant: 'light', protocolVersionId: pvId });
      const expMs = performance.now() - tExp0;
      expect(expRes.ok).toBe(true);
      expect(expMs).toBeLessThan(5000);

      const tFull0 = performance.now();
      const fullExpRes = await buildReviewExplorerExport(container, projectId, { variant: 'full', protocolVersionId: pvId });
      const fullExpMs = performance.now() - tFull0;
      expect(fullExpRes.ok).toBe(true);
      expect(fullExpMs).toBeLessThan(5000);
      if (fullExpRes.ok) {
        const b64Match = fullExpRes.value.html.match(/<script\s+id="slr-workbench-archive"\s+type="application\/octet-stream">([\s\S]*?)<\/script>/i);
        expect(b64Match?.[1]).toBeTruthy();
        const decoded = new TextDecoder().decode(gunzipSync(Buffer.from(b64Match![1]!, 'base64')));
        expect(decoded).toContain('"schemaVersion":"slr-workbench-archive/2.0"');
      }

      // 5. Cache invalidates immediately on DB mutation
      sqlite.prepare(
        `INSERT INTO human_decisions (id, project_id, protocol_version_id, record_id, stage, mode, decision, primary_code, all_codes_json, rationale, created_at)
         VALUES ('hum-new', ?, ?, 'rec-2000', 'STAGE_1', 'STANDARD', 'INCLUDE', 'NONE', '[]', 'Override', '2026-12-06T00:00:00Z')`
      ).run(projectId, pvId);
      const searchAfter = listJourneyRecords(container, projectId, { protocolVersionId: pvId, q: 'Study 2000' });
      expect(searchAfter.ok && searchAfter.value.items[0]?.decisionActor).toBe('HUMAN_OVERRIDDEN');

      console.info(
        `[M5.55 5k bench] warmSearch=${searchMs.toFixed(1)}ms meta=${metaMs.toFixed(1)}ms warmMeta=${metaWarmMs.toFixed(1)}ms warmAnatomy=${anatWarmMs.toFixed(1)}ms lightHtmlExport=${expMs.toFixed(1)}ms fullHtmlExport=${fullExpMs.toFixed(1)}ms`
      );
    } finally {
      container.close();
    }
  });
});
