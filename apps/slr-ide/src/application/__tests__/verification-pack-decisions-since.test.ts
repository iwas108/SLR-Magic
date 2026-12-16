import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handleExportVerificationPack } from '@/api/reporting-handlers';
import type { VerificationPackDocument } from '@/domain/reporting/verification-pack';
import type { VerificationPackDecisionsSinceDocument } from '@/domain/reporting/verification-pack-types';
import { createContainer, type AppContainer } from '@/infra/container';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';

function seedStage2HumanRecord(
  container: AppContainer,
  projectId: string,
  protocolVersionId: string,
  params: { title: string; stage2Decision: 'INCLUDE' | 'EXCLUDE' }
): string {
  const recRes = createManualRecord(container, projectId, {
    title: params.title, authors: 'Author, A.', year: '2026',
  });
  if (!recRes.ok || !recRes.value.recordId) throw new Error('Record creation failed');
  const recordId = recRes.value.recordId;
  container.screening.insertHumanDecision(projectId, {
    id: `s1-${recordId}`, projectId, recordId, stage: 'STAGE_1', mode: 'STANDARD', sampleId: null,
    decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [], qaScoresJson: null, qaTotal: null, qaBand: null,
    rationale: 'Pass T/A', protocolVersionId, createdAt: '2026-03-01T10:00:00Z',
  });
  container.screening.insertHumanDecision(projectId, {
    id: `s2-${recordId}`, projectId, recordId, stage: 'STAGE_2', mode: 'STANDARD', sampleId: null,
    decision: params.stage2Decision, primaryCode: params.stage2Decision === 'EXCLUDE' ? 'EC-6' : 'NONE',
    allCodes: params.stage2Decision === 'EXCLUDE' ? ['EC-6'] : [], qaScoresJson: null, qaTotal: null, qaBand: null,
    rationale: `Initial Stage 2 ${params.stage2Decision}`, protocolVersionId, createdAt: '2026-03-02T10:00:00Z',
  });
  return recordId;
}

describe('M5.40.3 Verification Pack decisions_since export', () => {
  let container: AppContainer;
  let tmpRoot: string;

  beforeEach(async () => {
    container = await createContainer({ dbPath: ':memory:' });
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m540-3-'));
  });

  afterEach(() => {
    container.close();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('exports decisions_since.json and .csv with human notes verbatim, latest-row reads, default 3-day window, and validation', async () => {
    const projRes = createProject(container, { name: 'Decisions Since Project' });
    if (!projRes.ok) throw new Error('Project failed');
    const projectId = projRes.value.id;

    const v1 = seedProtocolFromDocs(container, projectId);
    if (!v1.ok) throw new Error('Seed protocol failed');
    freezeProtocol(container, projectId, v1.value.id);
    const protoId = v1.value.id;

    const nowMs = container.clock.nowMs();
    const isoDaysAgo = (days: number, suffix = 'T10:00:00.000Z') =>
      `${new Date(nowMs - days * 86_400_000).toISOString().slice(0, 10)}${suffix}`;

    const recReExcl = seedStage2HumanRecord(container, projectId, protoId, { title: 'Re-excluded Twin', stage2Decision: 'INCLUDE' });
    const recReIncl = seedStage2HumanRecord(container, projectId, protoId, { title: 'Re-included Twin', stage2Decision: 'EXCLUDE' });
    const recReclass = seedStage2HumanRecord(container, projectId, protoId, { title: 'Reclassified Exclusion', stage2Decision: 'EXCLUDE' });
    const recUnchanged = seedStage2HumanRecord(container, projectId, protoId, { title: 'Confirmed Include', stage2Decision: 'INCLUDE' });
    const recBlind = seedStage2HumanRecord(container, projectId, protoId, { title: 'Blind Audit Only', stage2Decision: 'INCLUDE' });

    const recentTs1 = isoDaysAgo(1, 'T09:00:00.000Z');
    const recentTs2 = isoDaysAgo(1, 'T14:00:00.000Z');
    const finalVerbatimNote = 'Human review:\n"No edge measurement, host PC only" — Sec. 5.';
    container.screening.insertHumanDecision(projectId, {
      id: 'hd-reexcl-draft', projectId, recordId: recReExcl, stage: 'STAGE_2', mode: 'STANDARD', sampleId: null,
      decision: 'EXCLUDE', primaryCode: 'EC-5', allCodes: ['EC-5'], qaScoresJson: null, qaTotal: null, qaBand: null,
      rationale: 'Older draft note', protocolVersionId: protoId, createdAt: recentTs1,
    });
    container.screening.insertHumanDecision(projectId, {
      id: 'hd-reexcl-tie-1', projectId, recordId: recReExcl, stage: 'STAGE_2', mode: 'STANDARD', sampleId: null,
      decision: 'EXCLUDE', primaryCode: 'EC-6', allCodes: ['EC-6'], qaScoresJson: null, qaTotal: null, qaBand: null,
      rationale: 'Superseded same-timestamp note', protocolVersionId: protoId, createdAt: recentTs2,
    });
    container.screening.insertHumanDecision(projectId, {
      id: 'hd-reexcl-tie-2', projectId, recordId: recReExcl, stage: 'STAGE_2', mode: 'STANDARD', sampleId: null,
      decision: 'EXCLUDE', primaryCode: 'EC-6', allCodes: ['EC-6'], qaScoresJson: null, qaTotal: null, qaBand: null,
      rationale: finalVerbatimNote, protocolVersionId: protoId, createdAt: recentTs2,
    });

    const reInclTs = isoDaysAgo(2, 'T11:30:00.000Z');
    container.screening.insertHumanDecision(projectId, {
      id: 'hd-reincl-1', projectId, recordId: recReIncl, stage: 'STAGE_2', mode: 'STANDARD', sampleId: null,
      decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [], qaScoresJson: null, qaTotal: null, qaBand: null,
      rationale: 'Verified Table 3 reports 2.4 ms on Jetson.', protocolVersionId: protoId, createdAt: reInclTs,
    });

    const reclassTs = isoDaysAgo(5, 'T08:00:00.000Z');
    container.screening.insertHumanDecision(projectId, {
      id: 'hd-reclass-1', projectId, recordId: recReclass, stage: 'STAGE_2', mode: 'STANDARD', sampleId: null,
      decision: 'EXCLUDE', primaryCode: 'EC-5', allCodes: ['EC-5'], qaScoresJson: null, qaTotal: null, qaBand: null,
      rationale: 'No closed-loop twin', protocolVersionId: protoId, createdAt: reclassTs,
    });

    container.screening.insertHumanDecision(projectId, {
      id: 'hd-unchanged-1', projectId, recordId: recUnchanged, stage: 'STAGE_2', mode: 'STANDARD', sampleId: null,
      decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [], qaScoresJson: null, qaTotal: null, qaBand: null,
      rationale: 'Re-saved include note', protocolVersionId: protoId, createdAt: recentTs2,
    });
    container.screening.insertHumanDecision(projectId, {
      id: 'hd-blind-1', projectId, recordId: recBlind, stage: 'STAGE_2', mode: 'BLIND_AUDIT', sampleId: 'sample-1',
      decision: 'EXCLUDE', primaryCode: 'EC-6', allCodes: ['EC-6'], qaScoresJson: null, qaTotal: null, qaBand: null,
      rationale: 'Blind disagreement note', protocolVersionId: protoId, createdAt: recentTs2,
    });

    const auditBefore = container.auditEvents.listByProject(projectId).length;
    const totalChangesBefore = (container.sqlite.prepare('SELECT total_changes() as c').get() as { c: number }).c;

    // 1. Default 3-day window
    const defaultRes = await handleExportVerificationPack(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/reports/verification-pack`, { method: 'POST' }),
      { containerOverride: container, exportsRootDir: tmpRoot }
    );
    expect(defaultRes.status).toBe(200);
    const defaultBody = (await defaultRes.json()) as { outputDir: string; decisionsSinceCount: number; files: string[] };
    expect(defaultBody.decisionsSinceCount).toBe(2);
    expect(defaultBody.files).toEqual([
      'includes.json', 'includes.csv', 'decisions_since.json', 'decisions_since.csv', 'tiebreak_check.json',
    ]);

    const defaultDoc = JSON.parse(
      fs.readFileSync(path.join(defaultBody.outputDir, 'decisions_since.json'), 'utf8')
    ) as VerificationPackDecisionsSinceDocument;
    expect(defaultDoc.decisions).toEqual([
      {
        record_id: recReExcl, short_id: recReExcl.slice(-8), title: 'Re-excluded Twin',
        previous_effective_decision: 'INCLUDE', current_effective_decision: 'EXCLUDE',
        criterion: 'EC-6', human_note: finalVerbatimNote, timestamp: recentTs2,
      },
      {
        record_id: recReIncl, short_id: recReIncl.slice(-8), title: 'Re-included Twin',
        previous_effective_decision: 'EXCLUDE', current_effective_decision: 'INCLUDE',
        criterion: null, human_note: 'Verified Table 3 reports 2.4 ms on Jetson.', timestamp: reInclTs,
      },
    ]);

    const includesDoc = JSON.parse(fs.readFileSync(path.join(defaultBody.outputDir, 'includes.json'), 'utf8')) as VerificationPackDocument;
    expect(includesDoc.includes.map((i) => i.record_id)).not.toContain(recReExcl);
    expect(includesDoc.includes.map((i) => i.record_id)).toContain(recReIncl);

    const decisionsCsv = fs.readFileSync(path.join(defaultBody.outputDir, 'decisions_since.csv'), 'utf8');
    expect(decisionsCsv).toContain('record_id,short_id,title,previous_effective_decision,current_effective_decision,criterion,human_note,timestamp');
    expect(decisionsCsv).toContain('"Human review:\n""No edge measurement, host PC only"" — Sec. 5."');

    // 2. Explicit ?since=7 days ago and JSON body { since }
    const sevenDaysAgoDate = new Date(nowMs - 7 * 86_400_000).toISOString().slice(0, 10);
    const explicitRes = await handleExportVerificationPack(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/reports/verification-pack?since=${sevenDaysAgoDate}`, { method: 'POST' }),
      { containerOverride: container, exportsRootDir: tmpRoot }
    );
    expect(explicitRes.status).toBe(200);
    const explicitBody = (await explicitRes.json()) as { outputDir: string; decisionsSinceCount: number };
    expect(explicitBody.decisionsSinceCount).toBe(3);
    const explicitDoc = JSON.parse(fs.readFileSync(path.join(explicitBody.outputDir, 'decisions_since.json'), 'utf8')) as VerificationPackDecisionsSinceDocument;
    expect(explicitDoc.since_date).toBe(sevenDaysAgoDate);
    expect(explicitDoc.decisions[2]).toMatchObject({
      record_id: recReclass, previous_effective_decision: 'EXCLUDE', current_effective_decision: 'EXCLUDE',
      criterion: 'EC-5', human_note: 'No closed-loop twin',
    });

    const jsonBodyRes = await handleExportVerificationPack(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/reports/verification-pack`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ since: sevenDaysAgoDate }),
      }),
      { containerOverride: container, exportsRootDir: tmpRoot }
    );
    expect(jsonBodyRes.status).toBe(200);
    expect(((await jsonBodyRes.json()) as { decisionsSinceCount: number }).decisionsSinceCount).toBe(3);

    // 3. Invalid since date -> HTTP 400, zero writes, no PDF copies
    const badRes = await handleExportVerificationPack(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/reports/verification-pack?since=2026-02-30`, { method: 'POST' }),
      { containerOverride: container, exportsRootDir: tmpRoot }
    );
    expect(badRes.status).toBe(400);
    expect(container.auditEvents.listByProject(projectId).length).toBe(auditBefore);
    expect((container.sqlite.prepare('SELECT total_changes() as c').get() as { c: number }).c).toBe(totalChangesBefore);
    expect(fs.readdirSync(defaultBody.outputDir).sort()).toEqual([
      'decisions_since.csv', 'decisions_since.json', 'includes.csv', 'includes.json', 'tiebreak_check.json',
    ]);
  });
});
