import type { CanonicalRecord } from '@/domain/identification/types';
import type { ProtocolVersion } from '@/domain/protocol/protocol-version';
import { deriveStage1ScreeningResult } from '@/domain/screening/stage1-deriver';
import { parseAndValidateStage1Response } from '@/domain/screening/stage1-validator';
import { deriveStage2ScreeningResult } from '@/domain/screening/stage2-deriver';
import { extractMaxQuoteWordsFromSchema, parseAndValidateStage2Response } from '@/domain/screening/stage2-validator';
import { deriveStage3QualityResult } from '@/domain/screening/stage3-deriver';
import { extractMaxQuoteWordsFromStage3Schema, parseAndValidateStage3Response } from '@/domain/screening/stage3-validator';
import { evaluateCodingPayload } from '@/domain/coding/evaluate';
import { parseStage4PayloadText } from '@/domain/coding/parse-stage4-text';
import { extractMaxQuoteWordsFromStage4Schema, type CodebookDef } from '@/domain/coding/validate';
import type { StageResult } from '@/domain/screening/types';
import type { Result } from '@/domain/shared/result';
import { err, ok } from '@/domain/shared/result';
import type { ScreeningUseCaseDeps } from './screening-dto';
import { loadRecordFullTextContext } from './run-stage-helper';

interface StageValidationContext {
  readonly deps: Pick<ScreeningUseCaseDeps, 'fulltexts'>;
  readonly id: string;
  readonly projectId: string;
  readonly runId: string;
  readonly llmCallId: string;
  readonly stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3' | 'STAGE_4';
  readonly protocol: ProtocolVersion;
  readonly record: CanonicalRecord;
  readonly rawResponseText: string;
  readonly createdAt: string;
}

function validateStage1Result(params: StageValidationContext): Result<StageResult> {
  const validated = parseAndValidateStage1Response(params.rawResponseText, { schema: params.protocol.schemas.stage1 });
  if (!validated.ok) return validated;
  const derived = deriveStage1ScreeningResult({
    payload: validated.value, title: params.record.title, abstract: params.record.abstract,
  });
  return ok({
    id: params.id, projectId: params.projectId, runId: params.runId, llmCallId: params.llmCallId,
    recordId: params.record.id, stage: 'STAGE_1', payload: validated.value, derived,
    decision: derived.decision, primaryCode: derived.primaryCode, allCodes: derived.allCodes,
    qaTotal: null, qaBand: null, needsHuman: derived.needsHuman,
    needsHumanReasons: derived.needsHumanReasons, quoteChecks: derived.quoteChecks, createdAt: params.createdAt,
  });
}

function validateStage2Result(params: StageValidationContext, fullText: string, isGarbledOrShort: boolean): Result<StageResult> {
  const maxQuoteWords = extractMaxQuoteWordsFromSchema(params.protocol.schemas.stage2);
  const validated = parseAndValidateStage2Response(params.rawResponseText, { schema: params.protocol.schemas.stage2 });
  if (!validated.ok) return validated;
  const derived = deriveStage2ScreeningResult({
    payload: validated.value, fullText, isFullTextGarbledOrShort: isGarbledOrShort, maxQuoteWords,
  });
  return ok({
    id: params.id, projectId: params.projectId, runId: params.runId, llmCallId: params.llmCallId,
    recordId: params.record.id, stage: 'STAGE_2', payload: validated.value, derived,
    decision: derived.decision, primaryCode: derived.primaryCode, allCodes: derived.allCodes,
    qaTotal: null, qaBand: null, needsHuman: derived.needsHuman,
    needsHumanReasons: derived.needsHumanReasons, quoteChecks: derived.quoteChecks, createdAt: params.createdAt,
  });
}

function validateStage4Result(params: StageValidationContext, fullText: string): Result<StageResult> {
  const parsed = parseStage4PayloadText(params.rawResponseText);
  if (!parsed.ok) return parsed;
  const codebookDef = params.protocol.codebook as unknown as CodebookDef;
  const maxQuoteWords = extractMaxQuoteWordsFromStage4Schema(params.protocol.schemas.stage4);
  const evaluated = evaluateCodingPayload({
    payload: parsed.value, codebook: codebookDef, fullText, maxQuoteWords, consistencyRules: params.protocol.consistencyRules,
  });
  if (evaluated.validation.status === 'INVALID') {
    const errorMsgs = evaluated.validation.flags.filter((f) => f.severity === 'ERROR').map((f) => `${f.rule}: ${f.message}`).join('; ');
    return err('VALIDATION_ERROR', `Stage 4 validation failed: ${errorMsgs}`);
  }
  const quoteChecks = (evaluated.verifiedPayload.evidence ?? []).map((e) => ({
    criterionCode: 'NONE' as const, quote: e.quote, matchType: e.quote_verified ?? 'UNVERIFIED',
    quoteVerified: e.quote_verified !== 'UNVERIFIED', similarityScore: e.quote_verified !== 'UNVERIFIED' ? 1.0 : 0.0,
    location: e.location, page: e.page ?? null,
  }));
  return ok({
    id: params.id, projectId: params.projectId, runId: params.runId, llmCallId: params.llmCallId,
    recordId: params.record.id, stage: 'STAGE_4', payload: evaluated.verifiedPayload,
    validation: evaluated.validation, derived: evaluated.derived,
    decision: null, primaryCode: null, allCodes: [], qaTotal: null, qaBand: null, needsHuman: true,
    needsHumanReasons: evaluated.validation.flags.some((f) => f.rule === 'UNVERIFIED_QUOTE') ? (['UNVERIFIED_QUOTE'] as const) : ([] as const),
    quoteChecks, createdAt: params.createdAt,
  });
}

function validateStage3Result(params: StageValidationContext, fullText: string): Result<StageResult> {
  const maxQuoteWords = extractMaxQuoteWordsFromStage3Schema(params.protocol.schemas.stage3);
  const validated = parseAndValidateStage3Response(params.rawResponseText, { schema: params.protocol.schemas.stage3 });
  if (!validated.ok) return validated;
  const derived = deriveStage3QualityResult({
    payload: validated.value, fullText, qaThresholds: params.protocol.qaThresholds, maxQuoteWords,
  });
  return ok({
    id: params.id, projectId: params.projectId, runId: params.runId, llmCallId: params.llmCallId,
    recordId: params.record.id, stage: 'STAGE_3', payload: validated.value, derived,
    decision: null, primaryCode: null, allCodes: [], qaTotal: derived.qaTotal, qaBand: derived.qaBand,
    needsHuman: derived.needsHuman, needsHumanReasons: derived.needsHumanReasons,
    quoteChecks: derived.quoteChecks, createdAt: params.createdAt,
  });
}

export function validateAndBuildStageResult(params: StageValidationContext): Result<StageResult> {
  if (params.stage === 'STAGE_1') return validateStage1Result(params);
  const { fullText, isGarbledOrShort } = loadRecordFullTextContext(params.deps, params.projectId, params.record.id);
  if (params.stage === 'STAGE_2') return validateStage2Result(params, fullText, isGarbledOrShort);
  if (params.stage === 'STAGE_4') return validateStage4Result(params, fullText);
  return validateStage3Result(params, fullText);
}
