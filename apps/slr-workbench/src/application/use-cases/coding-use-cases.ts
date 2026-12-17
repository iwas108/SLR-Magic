import type {
  AuditEventRepositoryPort, ClockPort, FulltextRepositoryPort, IdentificationRepositoryPort,
  LlmProviderPort, ProjectRepositoryPort, ProtocolRepositoryPort, ScreeningRepositoryPort,
} from '@/application/ports';
import type { CodingRepositoryPort } from '@/application/ports/coding-ports';
import type { HitlDecisionRepositoryPort } from '@/application/ports/hitl-ports';
import { evaluateCodingPayload } from '@/domain/coding/evaluate';
import type { CodingRecordEntity, Stage4Payload } from '@/domain/coding/types';
import type { CodebookDef } from '@/domain/coding/validate';
import type { CanonicalRecord } from '@/domain/identification/types';
import type { ProtocolVersion } from '@/domain/protocol/protocol-version';
import { assembleFullTextForPrompt } from '@/domain/fulltext/fulltext-rules';
import { buildStageRepairPrompt } from '@/domain/screening/prompt-renderer';
import type { LlmProviderName } from '@/domain/screening/types';
import { sha256Hex } from '@/domain/shared/sha256';
import { generateUlid } from '@/domain/shared/ulid';
import { reviewCodingRecord } from './coding-review-use-cases';
import { loadRecordPdfDocument } from './run-stage-helper';

const nextId = (deps: { clock: ClockPort }): string => generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10));

export interface CodingUseCaseDeps {
  readonly clock: ClockPort;
  readonly projects: ProjectRepositoryPort;
  readonly protocols: ProtocolRepositoryPort;
  readonly identification: IdentificationRepositoryPort;
  readonly screening: ScreeningRepositoryPort;
  readonly fulltexts: FulltextRepositoryPort;
  readonly coding: CodingRepositoryPort;
  readonly hitlDecisions?: HitlDecisionRepositoryPort;
  readonly llmProvider: LlmProviderPort;
  readonly auditEvents: AuditEventRepositoryPort;
}

export interface Stage4RunParams {
  readonly projectId: string; readonly modelId: string; readonly thinkingLevel: 'LOW' | 'MEDIUM' | 'HIGH';
  readonly provider: LlmProviderName; readonly protocolVersionId: string; readonly recordIds?: readonly string[]; readonly runId?: string;
}

export interface Stage4RunResult {
  readonly processedCount: number; readonly validCount: number; readonly flaggedCount: number; readonly errorCount: number;
}

export class CodingUseCases {
  constructor(private readonly deps: CodingUseCaseDeps) {}

  async executeStage4Run(params: Stage4RunParams): Promise<Stage4RunResult> {
    const project = this.deps.projects.findById(params.projectId);
    if (!project) throw new Error(`Project ${params.projectId} not found`);
    if (!params.protocolVersionId) throw new Error('Stage 4 start requires an explicit protocolVersionId.');
    if (!params.modelId || !params.modelId.trim()) throw new Error('Stage 4 start requires an explicit modelId.');
    const activeProtocol = this.deps.protocols.findById(params.projectId, params.protocolVersionId);
    if (!activeProtocol) throw new Error(`Protocol version ${params.protocolVersionId} not found`);

    const codebook = activeProtocol.codebook as unknown as CodebookDef;
    if (!codebook || !codebook.fields) throw new Error('Active protocol has no codebook fields');

    const stage4Schema = (activeProtocol.schemas as unknown as Record<string, unknown> | undefined)?.stage4 ?? {
      type: 'object', properties: { evidence: { type: 'array' }, fields: { type: 'object' } },
    };
    const systemPrompt = activeProtocol.prompts.stage4?.systemPrompt ?? 'Extract Stage 4 coding from full text.';
    const allRecords = this.deps.identification.listRecords(params.projectId);
    const targetRecords = params.recordIds && params.recordIds.length > 0 ? allRecords.filter((r) => params.recordIds?.includes(r.id)) : allRecords;

    let validCount = 0, flaggedCount = 0, errorCount = 0, processedCount = 0;
    for (const record of targetRecords) {
      const outcome = await this.processSingleStage4Record({ params, activeProtocol, codebook, stage4Schema, systemPrompt, record });
      if (outcome.processed) processedCount++;
      if (outcome.status === 'VALID') validCount++;
      else if (outcome.status === 'VALID_WITH_FLAGS') flaggedCount++;
      else if (outcome.status === 'FLAGGED_ERROR') { flaggedCount++; errorCount++; }
      else errorCount++;
    }

    this.deps.auditEvents.insertProjectScoped(params.projectId, {
      id: nextId(this.deps), eventType: 'STAGE4_CODING_COMPLETED', entityType: 'CODING_RUN', entityId: params.projectId,
      payloadJson: JSON.stringify({ processedCount, validCount, flaggedCount, errorCount }), createdAt: this.deps.clock.nowIso(),
    });
    return { processedCount, validCount, flaggedCount, errorCount };
  }

  private async processSingleStage4Record(ctx: {
    params: Stage4RunParams;
    activeProtocol: ProtocolVersion;
    codebook: CodebookDef;
    stage4Schema: unknown;
    systemPrompt: string;
    record: CanonicalRecord;
  }): Promise<{ processed: boolean; status: 'VALID' | 'VALID_WITH_FLAGS' | 'ERROR' | 'FLAGGED_ERROR' }> {
    const { params, activeProtocol, codebook, stage4Schema, systemPrompt, record } = ctx;
    const pdfRes = loadRecordPdfDocument(
      { fulltexts: this.deps.fulltexts, fileDerivatives: (this.deps as { fileDerivatives?: import('../ports/file-derivatives-ports').FileDerivativesRepositoryPort }).fileDerivatives },
      params.projectId, record.id,
    );
    if (pdfRes.exceedsLimits || !pdfRes.isEligible || !pdfRes.pdfDocument) {
      const isLimit = Boolean(pdfRes.exceedsLimits);
      this.deps.auditEvents.insertProjectScoped(params.projectId, {
        id: nextId(this.deps), eventType: isLimit ? 'STAGE4_PDF_LIMIT_EXCEEDED' : 'STAGE4_NEEDS_PDF',
        entityType: 'record', entityId: record.id,
        payloadJson: JSON.stringify(isLimit
          ? { outcomeStatus: 'NOT_ASSESSED', errorCode: pdfRes.limitErrorCode ?? 'PDF_LIMIT_EXCEEDED', reason: pdfRes.limitReason ?? 'PDF exceeded limits (>50MB or >1000 pages)' }
          : { errorCode: 'STAGE4_NEEDS_PDF', reason: 'needs PDF' }),
        createdAt: this.deps.clock.nowIso(),
      });
      return { processed: false, status: 'ERROR' };
    }

    const latestFile = this.deps.fulltexts.findLatestFileByRecord(params.projectId, record.id);
    let fullText = `${record.title}\n\n${record.abstract ?? ''}`;
    if (latestFile) {
      const text = assembleFullTextForPrompt(this.deps.fulltexts.listFileTextsByFile(params.projectId, latestFile.id));
      if (text.trim().length > 0) fullText = text;
    }

    const template = activeProtocol.prompts.stage4?.userPrompt ?? 'Title: {{paper_title}}\nBibTeX Key: {{bibtex_key}}\n\nThe full text is attached as a PDF.';
    const userPrompt = template.replaceAll('{{paper_id}}', record.id).replaceAll('{{paper_title}}', record.title).replaceAll('{{bibtex_key}}', record.dbRecordId ?? record.id);
    const llmRes = await this.deps.llmProvider.generate({
      provider: params.provider, modelId: params.modelId, thinkingLevel: params.thinkingLevel, recordId: record.id,
      attemptNumber: 1, stage: 'STAGE_4', pdfDocument: pdfRes.pdfDocument, systemPrompt, userPrompt, responseSchema: stage4Schema as Record<string, unknown>,
    });

    let rawPayload: Stage4Payload | null = null;
    try {
      rawPayload = JSON.parse(llmRes.rawResponseText) as Stage4Payload;
    } catch {
      const repairRes = await this.deps.llmProvider.generate({
        provider: params.provider, modelId: params.modelId, thinkingLevel: params.thinkingLevel, recordId: record.id,
        attemptNumber: 2, stage: 'STAGE_4', pdfDocument: pdfRes.pdfDocument, systemPrompt,
        userPrompt: buildStageRepairPrompt('STAGE_4', userPrompt, 'Response was not valid JSON.'),
        responseSchema: stage4Schema as Record<string, unknown>,
      });
      try { rawPayload = JSON.parse(repairRes.rawResponseText) as Stage4Payload; } catch { rawPayload = null; }
    }

    if (!rawPayload) {
      this.deps.auditEvents.insertProjectScoped(params.projectId, {
        id: nextId(this.deps), eventType: 'STAGE4_PARSE_FAILED', entityType: 'record', entityId: record.id,
        payloadJson: JSON.stringify({ error: 'Unreadable LLM response after repair attempt' }), createdAt: this.deps.clock.nowIso(),
      });
      return { processed: false, status: 'FLAGGED_ERROR' };
    }

    const { validation, verifiedPayload, derived } = evaluateCodingPayload({
      payload: rawPayload, codebook, fullText, consistencyRules: activeProtocol.consistencyRules,
    });
    const codingRecord: CodingRecordEntity = {
      id: nextId(this.deps), projectId: params.projectId, recordId: record.id, protocolVersionId: activeProtocol.id,
      coderType: 'AI', coderId: params.modelId, codebookVersion: codebook.version ?? activeProtocol.semver,
      codebookSha256: sha256Hex(JSON.stringify(codebook)), promptTemplateId: 'stage4_v1', promptHash: sha256Hex(userPrompt),
      llmAuditLogId: null, payload: verifiedPayload, validation, derived, status: validation.status, supersededBy: null, createdAt: this.deps.clock.nowIso(),
    };
    const existingAi = this.deps.coding.getCurrentByRecordId(params.projectId, record.id, 'AI');
    if (existingAi) this.deps.coding.supersedeRecord(params.projectId, existingAi.id, codingRecord);
    else this.deps.coding.insertCodingRecord(params.projectId, codingRecord);

    return {
      processed: true,
      status: validation.status === 'VALID' ? 'VALID' : validation.status === 'VALID_WITH_FLAGS' ? 'VALID_WITH_FLAGS' : 'ERROR',
    };
  }

  listCurrentRecords(projectId: string): CodingRecordEntity[] {
    return this.deps.coding.listAllCurrent(projectId);
  }

  getCurrentRecord(projectId: string, recordId: string): CodingRecordEntity | null {
    return this.deps.coding.getCurrentByRecordId(projectId, recordId);
  }

  reviewCodingRecord(params: { readonly projectId: string; readonly recordId: string; readonly payload: Stage4Payload; readonly reviewerId: string }): CodingRecordEntity {
    return reviewCodingRecord(this.deps, params);
  }
}

export { reviewCodingRecord } from './coding-review-use-cases';
export const executeStage4Run = (deps: CodingUseCaseDeps, params: Stage4RunParams) => new CodingUseCases(deps).executeStage4Run(params);
export const listCurrentCodingRecords = (deps: CodingUseCaseDeps, projectId: string) => new CodingUseCases(deps).listCurrentRecords(projectId);
export const getCurrentCodingRecord = (deps: CodingUseCaseDeps, projectId: string, recordId: string) => new CodingUseCases(deps).getCurrentRecord(projectId, recordId);
