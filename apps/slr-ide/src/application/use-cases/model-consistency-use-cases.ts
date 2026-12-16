import { ModelConsistencyRunSchema, type ModelProfile } from '@slr-magic/contracts';
import type {
  AuditEventRepositoryPort,
  ClockPort,
  FulltextRepositoryPort,
  LlmProviderPort,
  ProjectRepositoryPort,
  ProtocolRepositoryPort,
} from '@/application/ports';
import type {
  LlmProposalRepositoryPort,
  ModelConsistencyRepositoryPort,
  StoredLlmProposal,
  StoredModelConsistencyRun,
} from '@/application/ports/model-consistency-ports';
import { err, ok, type Result } from '@/domain/shared/result';
import { generateUlid } from '@/domain/shared/ulid';
import {
  assertSamePeerClass,
  computeModelConsistencyReport,
  type ModelConsistencyReport,
} from '@/domain/validation/model-consistency';
import {
  evaluateSinglePeerProposal,
  runBoundedConsistencyQueue,
} from './model-consistency-runner';

export interface ModelConsistencyUseCaseDeps {
  readonly projects: ProjectRepositoryPort;
  readonly protocols: ProtocolRepositoryPort;
  readonly fulltexts: FulltextRepositoryPort;
  readonly llmProvider: LlmProviderPort;
  readonly llmProposals: LlmProposalRepositoryPort;
  readonly modelConsistencyRuns: ModelConsistencyRepositoryPort;
  readonly auditEvents: AuditEventRepositoryPort;
  readonly clock: ClockPort;
}

export interface SameClassConsistencyRunResult {
  readonly run: StoredModelConsistencyRun;
  readonly report: ModelConsistencyReport;
  readonly proposals: readonly StoredLlmProposal[];
}

/**
 * Runs K >= 2 same-class peer models at temperature 0 against a FROZEN protocol,
 * persists non-authoritative `PROPOSAL` records to `llm_proposals`, and stores
 * Fleiss' kappa, Krippendorff's alpha, and quote-grounding metrics.
 */
export async function runSameClassConsistencyEvaluation(
  deps: ModelConsistencyUseCaseDeps,
  input: {
    readonly projectId: string;
    readonly protocolVersionId: string;
    readonly stage: number;
    readonly paperIds: readonly string[];
    readonly profiles: readonly ModelProfile[];
    readonly systemPrompt: string;
    readonly responseSchema: Record<string, unknown>;
    readonly fallbackTextByPaperId?: Readonly<Record<string, string>>;
    readonly concurrency?: number;
  }
): Promise<Result<SameClassConsistencyRunResult>> {
  const project = deps.projects.findById(input.projectId);
  if (!project) return err('NOT_FOUND', `Project not found (${input.projectId}).`);

  const protocol = deps.protocols.findById(input.projectId, input.protocolVersionId);
  if (!protocol) return err('NOT_FOUND', `Protocol version not found (${input.protocolVersionId}).`);
  if (protocol.status !== 'FROZEN') {
    return err('CONFLICT', 'Same-class consistency runs require a FROZEN protocol version.');
  }
  if (input.paperIds.length === 0) {
    return err('VALIDATION_ERROR', 'At least one paperId is required.');
  }
  const classCheck = assertSamePeerClass(input.profiles);
  if (!classCheck.ok) return classCheck;

  const runGroupId = generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10));
  const concurrency = Math.min(6, Math.max(1, input.concurrency !== undefined ? input.concurrency : 2));

  const paperPagesCache = new Map<
    string,
    ReadonlyArray<{ readonly pageNumber: number; readonly text: string }>
  >();
  for (const paperId of input.paperIds) {
    const latestFile = deps.fulltexts.findLatestFileByRecord(input.projectId, paperId);
    const dbPages = latestFile ? deps.fulltexts.listFileTextsByFile(input.projectId, latestFile.id) : [];
    if (dbPages.length > 0) {
      paperPagesCache.set(paperId, dbPages.map((p) => ({ pageNumber: p.pageNumber, text: p.textRaw })));
    } else {
      const fb = input.fallbackTextByPaperId?.[paperId];
      paperPagesCache.set(paperId, fb && fb.trim() ? [{ pageNumber: 1, text: fb.trim() }] : []);
    }
  }

  const tasks = input.paperIds.flatMap((paperId) => {
    const pages = paperPagesCache.get(paperId) ?? [];
    return input.profiles.map(
      (profile) => () =>
        evaluateSinglePeerProposal({
          projectId: input.projectId,
          protocolVersionId: input.protocolVersionId,
          stage: input.stage,
          runGroupId,
          paperId,
          pages,
          profile,
          systemPrompt: input.systemPrompt,
          responseSchema: input.responseSchema,
          llmProvider: deps.llmProvider,
          llmProposals: deps.llmProposals,
          clock: deps.clock,
        })
    );
  });

  const outcomes = await runBoundedConsistencyQueue(tasks, concurrency);
  const proposals = outcomes.map((o) => o.stored);
  const report = computeModelConsistencyReport({
    modelProfileIds: input.profiles.map((p) => p.id),
    proposals: outcomes.map((o) => o.metric),
  });

  const nowIso = deps.clock.nowIso();
  const validatedCore = ModelConsistencyRunSchema.parse({
    id: generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10)),
    projectId: input.projectId,
    protocolVersionId: input.protocolVersionId,
    stage: input.stage,
    runGroupId,
    modelProfileIds: report.modelProfileIds,
    fleissKappa: report.fleissKappa,
    krippendorffAlpha: report.krippendorffAlpha,
    percentAgreement: report.percentAgreement,
    quoteGroundingRate: report.overallQuoteGroundingRate,
    createdAt: nowIso,
  });

  const run: StoredModelConsistencyRun = { ...validatedCore, summaryJson: JSON.stringify(report) };
  deps.modelConsistencyRuns.insertRun(input.projectId, run);

  deps.auditEvents.insertProjectScoped(input.projectId, {
    id: generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10)),
    eventType: 'MODEL_CONSISTENCY_RUN_COMPLETED',
    entityType: 'model_consistency_run',
    entityId: run.id,
    payloadJson: JSON.stringify({
      runGroupId,
      stage: input.stage,
      peerClass: classCheck.value,
      modelCount: input.profiles.length,
      paperCount: input.paperIds.length,
      fleissKappa: report.fleissKappa,
      krippendorffAlpha: report.krippendorffAlpha,
      quoteGroundingRate: report.overallQuoteGroundingRate,
    }),
    createdAt: nowIso,
  });

  return ok({ run, report, proposals });
}

export function listModelConsistencyRuns(
  deps: Pick<ModelConsistencyUseCaseDeps, 'projects' | 'modelConsistencyRuns'>,
  projectId: string,
  protocolVersionId: string,
  stage?: number
): Result<StoredModelConsistencyRun[]> {
  if (!deps.projects.findById(projectId)) {
    return err('NOT_FOUND', `Project not found (${projectId}).`);
  }
  return ok(deps.modelConsistencyRuns.listByProtocolStage(projectId, protocolVersionId, stage));
}
