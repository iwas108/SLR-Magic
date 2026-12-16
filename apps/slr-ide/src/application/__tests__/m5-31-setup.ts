import { PDFDocument } from 'pdf-lib';
import type { Stage1Payload, Stage2Payload } from '@/domain/screening/types';
import {
  attachManualFullText,
} from '../use-cases/fulltext-use-cases';
import { recordFileCheckDecision } from '../use-cases/fulltext-ingest';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { createProject } from '../use-cases/project-use-cases';
import {
  createDraftFromParent,
  freezeProtocol,
  seedProtocolFromDocs,
  updateProtocolDraft,
} from '../use-cases/protocol-use-cases';
import { startStage1Run } from '../use-cases/run-use-cases';
import { initProjectStageSettings } from '../use-cases/stage-settings-use-cases';
import { type M529SetupContainer, unwrap, yieldTick } from './m5-29-setup';

export type M531SetupContainer = Omit<M529SetupContainer, 'sqlite'> &
  Parameters<typeof startStage1Run>[0] &
  Parameters<typeof attachManualFullText>[0] &
  Parameters<typeof createManualRecord>[0] &
  Parameters<typeof recordFileCheckDecision>[0] & {
    readonly sqlite: { prepare: (sql: string) => { run: (a: string, b?: string, c?: string) => unknown } };
  };

export const V110_STORED_FP =
  '23749234b0bd4f0ca7a835d1496bb1fe47b1422e1da80c67653c9cda9618e94f';
export const V120_STORED_FP =
  'e5ec2c7346f1dc609f1428225716b8a20e39a1e81b0094fdcc3b5af5776b63d7';

async function freezeUpdatedStagePrompt(
  container: M531SetupContainer,
  projectId: string,
  parentId: string,
  bumpKind: 'minor' | 'patch',
  stage: 'stage2' | 'stage3' | 'stage4',
  note: string,
  hashScheme?: 1
) {
  const draft = unwrap(createDraftFromParent(container, projectId, parentId, { bumpKind, changeNote: note }));
  unwrap(
    updateProtocolDraft(container, projectId, draft.id, {
      prompts: {
        ...draft.prompts,
        [stage]: { ...draft.prompts[stage], systemPrompt: `${draft.prompts[stage].systemPrompt}\n# ${note}` },
      },
    })
  );
  const frozen = unwrap(freezeProtocol(container, projectId, draft.id));
  await yieldTick();
  if (hashScheme === 1) {
    container.sqlite.prepare('UPDATE protocol_versions SET hash_scheme = 1 WHERE id = ?').run(frozen.id);
  }
  return frozen;
}

export async function buildM531ChainFixture(container: M531SetupContainer) {
  const project = unwrap(createProject(container, { name: 'M5.31 Real Chain' }));
  initProjectStageSettings(container, project.id);

  const seed = unwrap(seedProtocolFromDocs(container, project.id));
  const v100 = unwrap(freezeProtocol(container, project.id, seed.id));
  await yieldTick();

  const d110 = unwrap(createDraftFromParent(container, project.id, v100.id, { bumpKind: 'minor', changeNote: '1.1.0 baseline' }));
  const v110 = unwrap(freezeProtocol(container, project.id, d110.id));
  await yieldTick();
  const v110Fps = { ...(v110.stageFingerprints ?? { STAGE_1: '', STAGE_2: '', STAGE_3: '', STAGE_4: '' }), STAGE_1: V110_STORED_FP };
  container.sqlite
    .prepare('UPDATE protocol_versions SET parent_version_id = NULL, hash_scheme = 1, stage_fingerprints_json = ? WHERE id = ?')
    .run(JSON.stringify(v110Fps), v110.id);

  const v120 = await freezeUpdatedStagePrompt(container, project.id, v110.id, 'minor', 'stage2', '1.2.0 S2 prompt', 1);
  const v130 = await freezeUpdatedStagePrompt(container, project.id, v120.id, 'minor', 'stage3', '1.3.0 S3 prompt', 1);
  const v140 = await freezeUpdatedStagePrompt(container, project.id, v130.id, 'minor', 'stage4', '1.4.0 S4 prompt', 1);
  const v141 = await freezeUpdatedStagePrompt(container, project.id, v140.id, 'patch', 'stage4', '1.4.1 S4 streaming');

  const staleInhV141 = {
    STAGE_1: { status: 'inherited', sourceVersionId: v120.id, sourceSemver: '1.2.0', parentFingerprint: 'dummy', reason: 'inherited from v1.2.0' },
    STAGE_2: { status: 'inherited', sourceVersionId: v120.id, sourceSemver: '1.2.0', parentFingerprint: 'dummy', reason: 'inherited from v1.2.0' },
    STAGE_3: { status: 'inherited', sourceVersionId: v130.id, sourceSemver: '1.3.0', parentFingerprint: 'dummy', reason: 'inherited from v1.3.0' },
    STAGE_4: { status: 'own', sourceVersionId: v141.id, sourceSemver: '1.4.1', parentFingerprint: 'dummy', reason: 'own' },
  };
  container.sqlite.prepare('UPDATE protocol_versions SET stage_inheritance_json = ? WHERE id = ?').run(JSON.stringify(staleInhV141), v141.id);

  const recRes = createManualRecord(container, project.id, {
    title: 'Edge Digital Twin Study',
    authors: 'Author A',
    year: '2025',
    abstract: 'Investigating edge digital twins.',
  });
  if (!recRes.ok) throw new Error(recRes.error);
  const recordId = recRes.value.recordId!;
  const nowIso = container.clock.nowIso();

  const s1Run = unwrap(
    await startStage1Run(container, project.id, {
      stage: 'STAGE_1',
      protocolVersionId: v110.id,
      runKind: 'PRODUCTION',
      provider: 'MOCK',
      modelId: 'mock-stage1-v2',
      thinkingLevel: 'LOW',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 0,
      targetScope: 'ALL_UNSCREENED',
    })
  );
  const s1Jobs = container.screening.listJobsByRun(project.id, s1Run.id);
  container.screening.insertLlmCall(project.id, {
    id: 'call-s1', projectId: project.id, runId: s1Run.id, jobId: s1Jobs[0]!.id, recordId, attemptNumber: 1,
    provider: 'MOCK', modelId: 'mock-stage1-v2', thinkingLevel: 'LOW', status: 'completed',
    errorCode: null, errorMessage: null, interactionId: null, serviceTier: null, temperature: 1.0,
    maxOutputTokens: 1000, inputMethod: 'text_only', pdfSha256: null, fileUri: null, requestHash: 'hash-call-s1',
    rawRequestJson: '{}', rawResponseText: '{}', inputTokens: 100, outputTokens: 50, thinkingTokens: 0,
    cachedTokens: 0, usageJson: null, warning: null, durationMs: 100, costUsd: 0, sdkVersion: '2.30.0', createdAt: nowIso,
  });
  container.screening.insertStageResult(project.id, {
    id: 'res-s1', projectId: project.id, runId: s1Run.id, llmCallId: 'call-s1', recordId, stage: 'STAGE_1',
    decision: 'INCLUDE', primaryCode: null, allCodes: [],
    payload: { schemaVersion: 'v2', criteria: [], confidence: 0.95 } as unknown as Stage1Payload,
    derived: { decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [], needsHuman: false, needsHumanReasons: [], quoteChecks: [] },
    qaTotal: null, qaBand: null, needsHuman: false, needsHumanReasons: [], quoteChecks: [], createdAt: nowIso,
  });

  const pdfDoc = await PDFDocument.create();
  pdfDoc.addPage([600, 400]);
  const attachRes = await attachManualFullText(container, project.id, {
    recordId, fileName: 'edge_dt.pdf', rawContent: Buffer.from(await pdfDoc.save()).toString('latin1'),
  });
  if (!attachRes.ok) throw new Error(attachRes.error);
  const confirmRes = recordFileCheckDecision(container, project.id, { fileId: attachRes.value.file.id, action: 'CONFIRM', note: 'Verified PDF' });
  if (!confirmRes.ok) throw new Error(confirmRes.error);

  const s2Run = unwrap(
    await startStage1Run(container, project.id, {
      stage: 'STAGE_2',
      protocolVersionId: v120.id,
      runKind: 'PRODUCTION',
      provider: 'MOCK',
      modelId: 'mock-stage2-v2',
      thinkingLevel: 'LOW',
      concurrency: 1,
      minDelayMs: 0,
      budgetCapUsd: 0,
      targetScope: 'ALL_UNSCREENED',
    })
  );
  const s2Jobs = container.screening.listJobsByRun(project.id, s2Run.id);
  container.screening.insertLlmCall(project.id, {
    id: 'call-s2', projectId: project.id, runId: s2Run.id, jobId: s2Jobs[0]!.id, recordId, attemptNumber: 1,
    provider: 'MOCK', modelId: 'mock-stage2-v2', thinkingLevel: 'LOW', status: 'completed',
    errorCode: null, errorMessage: null, interactionId: null, serviceTier: null, temperature: 1.0,
    maxOutputTokens: 1000, inputMethod: 'files', pdfSha256: null, fileUri: null, requestHash: 'hash-call-s2',
    rawRequestJson: '{}', rawResponseText: '{}', inputTokens: 100, outputTokens: 50, thinkingTokens: 0,
    cachedTokens: 0, usageJson: null, warning: null, durationMs: 100, costUsd: 0, sdkVersion: '2.30.0', createdAt: nowIso,
  });
  container.screening.insertStageResult(project.id, {
    id: 'res-s2', projectId: project.id, runId: s2Run.id, llmCallId: 'call-s2', recordId, stage: 'STAGE_2',
    decision: 'INCLUDE', primaryCode: null, allCodes: [],
    payload: { schemaVersion: 'v2', criteria: [], confidence: 0.95 } as unknown as Stage2Payload,
    derived: { decision: 'INCLUDE', primaryCode: 'NONE', allCodes: [], needsHuman: false, needsHumanReasons: [], quoteChecks: [] },
    qaTotal: null, qaBand: null, needsHuman: false, needsHumanReasons: [], quoteChecks: [], createdAt: nowIso,
  });
  container.screening.insertHumanDecision(project.id, {
    id: 'hd-s2', projectId: project.id, recordId, stage: 'STAGE_2', mode: 'STANDARD', sampleId: null,
    decision: 'INCLUDE', primaryCode: null, allCodes: [], qaScoresJson: null, qaTotal: null, qaBand: null,
    rationale: 'Confirmed Stage 2 INCLUDE', protocolVersionId: v120.id, createdAt: nowIso,
  });

  const v120Fps = { ...(v120.stageFingerprints ?? { STAGE_1: '', STAGE_2: '', STAGE_3: '', STAGE_4: '' }), STAGE_1: V120_STORED_FP };
  const staleInhV120 = {
    ...(v120.stageInheritance ?? {}),
    STAGE_1: { status: 'own', sourceVersionId: v120.id, sourceSemver: '1.2.0', parentFingerprint: V110_STORED_FP, reason: 'own (changed: )' },
  };
  container.sqlite
    .prepare('UPDATE protocol_versions SET stage_fingerprints_json = ?, stage_inheritance_json = ? WHERE id = ?')
    .run(JSON.stringify(v120Fps), JSON.stringify(staleInhV120), v120.id);

  return { project, v110, v120, v130, v140, v141, recordId };
}
