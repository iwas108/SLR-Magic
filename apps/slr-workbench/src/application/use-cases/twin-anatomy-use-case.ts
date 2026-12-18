import type {
  FileTemplateLoaderPort,
  ProjectRepositoryPort,
  ReportingRepositoryPort,
} from '@/application/ports';
import type { JourneyRepositoryPort } from '@/application/ports/journey-ports';
import type { CodebookDef } from '@/domain/coding/validate';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import { computeQaMaxTotalFromProtocol } from '@/domain/protocol/qa-rubric-policy';
import { err, ok, type Result } from '@/domain/shared/result';
import { computeCohortSummary, type CohortSummary } from '@/domain/visual/cohort';
import { buildSceneModel, type SceneModel, type SceneProvenanceSummary } from '@/domain/visual/scene-model';
import { parseAnatomyTemplateYaml, type AnatomyTemplate } from '@/domain/visual/template-schema';
import {
  findDuplicateTemplateKeys,
  validateTemplateAgainstCodebook,
  type TemplateValidationReport,
} from '@/domain/visual/template-validate';
import type { IncludedStudyExportRow } from '@/domain/reporting/additional-exports';
import {
  loadCodingOfRecordDataset,
  type CodingDatasetDepsWithLock,
} from './coding-record-dataset';
import { buildAnatomyProvenanceMap } from './twin-anatomy-provenance';
import {
  buildTwinAnatomyCacheKey, getCachedTemplateEval, getCachedTwinAnatomy,
  setCachedTemplateEval, setCachedTwinAnatomy,
} from './twin-anatomy-cache';
import type { CachedParsedTemplateEntry } from './perf-cache-registry';

export const DEFAULT_TEMPLATE_FILE = 'edge-dt-anatomy.v2.yaml';

export interface VisualTemplateSummaryDto {
  readonly fileName: string;
  readonly templateId: string;
  readonly templateVersion: string;
  readonly title: string;
  readonly codebookName: string;
  readonly codebookVersion: string;
  readonly sha256: string;
  readonly isDefault: boolean;
  readonly valid: boolean;
  readonly selectable: boolean;
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
  readonly usedFields: readonly string[];
  readonly indirectlyUsedFields: readonly string[];
  readonly unusedFields: readonly string[];
}

export interface TwinAnatomyResponseDto {
  readonly template: {
    readonly fileName: string;
    readonly templateId: string;
    readonly templateVersion: string;
    readonly title: string;
    readonly sha256: string;
  };
  readonly protocolVersionId: string | null;
  readonly activeCodebookVersion: string;
  readonly blindLock: {
    readonly active: boolean;
    readonly preDrawLockActive: boolean;
    readonly activeSampleLocked: boolean;
    readonly withheldRecordCount: number;
  };
  readonly scenes: readonly SceneModel[];
  readonly cohort: CohortSummary;
}

export type TwinAnatomyUseCaseDeps = CodingDatasetDepsWithLock & {
    readonly projects: ProjectRepositoryPort;
    readonly reporting: ReportingRepositoryPort;
    readonly templateLoader: FileTemplateLoaderPort;
    readonly journey?: JourneyRepositoryPort;
  };

function resolveActiveCodebook(
  deps: TwinAnatomyUseCaseDeps,
  projectId: string,
  protocolVersionId?: string
): { readonly protocolVersionId: string | null; readonly codebook: CodebookDef; readonly codebookSig: string } {
  const protocols = deps.protocols.listByProject(projectId);
  const active = selectActiveProtocolVersion(protocols, protocolVersionId);
  if (active?.codebook) {
    return { protocolVersionId: active.id, codebook: active.codebook as unknown as CodebookDef, codebookSig: active.contentSha256 || active.id };
  }
  return { protocolVersionId: active?.id ?? null, codebook: { codebook_id: 'edge-dt-slr', version: '2.3.0', fields: [] }, codebookSig: 'fallback-2.3.0' };
}

function buildSummaryDto(e: CachedParsedTemplateEntry, dupKeys: ReadonlySet<string>): VisualTemplateSummaryDto {
  if (!e.template || !e.validation) {
    return {
      fileName: e.fileName, templateId: '', templateVersion: '', title: e.fileName,
      codebookName: '', codebookVersion: '', sha256: e.sha256,
      isDefault: e.fileName === DEFAULT_TEMPLATE_FILE, valid: false, selectable: false,
      errors: [e.parseError ?? 'Invalid YAML template'], warnings: [],
      usedFields: [], indirectlyUsedFields: [], unusedFields: [],
    };
  }
  const key = `${e.template.template_id}@${e.template.template_version}`;
  const dupErr = dupKeys.has(key)
    ? [`Duplicate template_id and template_version (${key}) across template files.`]
    : [];
  const errors = [...e.validation.errors, ...dupErr];
  const valid = errors.length === 0;
  return {
    fileName: e.fileName, templateId: e.template.template_id, templateVersion: e.template.template_version,
    title: e.template.title, codebookName: e.template.codebook.name, codebookVersion: e.template.codebook.version,
    sha256: e.sha256, isDefault: e.fileName === DEFAULT_TEMPLATE_FILE, valid, selectable: valid,
    errors, warnings: e.validation.warnings, usedFields: e.validation.usedFields,
    indirectlyUsedFields: e.validation.indirectlyUsedFields, unusedFields: e.validation.unusedFields,
  };
}

function evaluateAllTemplateFiles(
  deps: TwinAnatomyUseCaseDeps,
  codebook: CodebookDef,
  codebookSig: string
): {
  readonly entries: readonly CachedParsedTemplateEntry[];
  readonly summaries: readonly VisualTemplateSummaryDto[];
} {
  const files = deps.templateLoader.listTemplateFiles();
  const filesSig = files.map((f) => `${f.fileName}:${f.sha256}`).join('|');
  const cacheKey = `${filesSig}::${codebookSig}`;
  const cached = getCachedTemplateEval(cacheKey);
  if (cached) return cached;

  const parsedList: CachedParsedTemplateEntry[] = files.map((f) => {
    const parsed = parseAnatomyTemplateYaml(f.yamlText);
    if (!parsed.ok) {
      return { fileName: f.fileName, sha256: f.sha256, template: null, parseError: parsed.error, validation: null };
    }
    return {
      fileName: f.fileName, sha256: f.sha256, template: parsed.value,
      parseError: null, validation: validateTemplateAgainstCodebook(parsed.value, codebook),
    };
  });
  const dupKeys = findDuplicateTemplateKeys(
    parsedList
      .filter((e): e is CachedParsedTemplateEntry & { readonly template: AnatomyTemplate } => e.template !== null)
      .map((e) => ({ fileName: e.fileName, templateId: e.template.template_id, templateVersion: e.template.template_version }))
  );
  const result = { entries: parsedList, summaries: parsedList.map((e) => buildSummaryDto(e, dupKeys)) };
  setCachedTemplateEval(cacheKey, result);
  return result;
}

export function listVisualTemplates(
  deps: TwinAnatomyUseCaseDeps,
  projectId: string,
  protocolVersionId?: string
): Result<{ readonly templates: readonly VisualTemplateSummaryDto[] }> {
  const project = deps.projects.findById(projectId);
  if (!project) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);

  const { codebook, codebookSig } = resolveActiveCodebook(deps, projectId, protocolVersionId);
  const { summaries } = evaluateAllTemplateFiles(deps, codebook, codebookSig);
  return ok({ templates: summaries });
}

export function validateVisualTemplateYaml(
  deps: TwinAnatomyUseCaseDeps,
  projectId: string,
  yamlText: string,
  protocolVersionId?: string
): Result<TemplateValidationReport & { readonly templateId?: string; readonly templateVersion?: string }> {
  const project = deps.projects.findById(projectId);
  if (!project) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);

  const parsed = parseAnatomyTemplateYaml(yamlText);
  if (!parsed.ok) {
    return ok({
      ok: false,
      errors: [parsed.error],
      warnings: [],
      usedFields: [],
      indirectlyUsedFields: [],
      unusedFields: [],
    });
  }
  const { codebook } = resolveActiveCodebook(deps, projectId, protocolVersionId);
  const report = validateTemplateAgainstCodebook(parsed.value, codebook);
  return ok({
    ...report,
    templateId: parsed.value.template_id,
    templateVersion: parsed.value.template_version,
  });
}

export function getTwinAnatomyScenes(
  deps: TwinAnatomyUseCaseDeps,
  projectId: string,
  options?: {
    readonly template?: string;
    readonly record?: string;
    readonly protocolVersionId?: string;
    readonly preloaded?: {
      readonly dataset?: ReturnType<typeof loadCodingOfRecordDataset>;
      readonly includedRows?: readonly IncludedStudyExportRow[];
      readonly provenanceById?: ReadonlyMap<string, SceneProvenanceSummary>;
    };
  }
): Result<TwinAnatomyResponseDto> {
  const project = deps.projects.findById(projectId);
  if (!project) return err('NOT_FOUND', `Project not found (id: ${projectId}).`);

  const { codebook, codebookSig, protocolVersionId: resolvedPvId } = resolveActiveCodebook(deps, projectId, options?.protocolVersionId);
  const { entries, summaries } = evaluateAllTemplateFiles(deps, codebook, codebookSig);
  const explicitTemplate = options?.template?.trim();
  const defaultChoice =
    summaries.find((s) => s.fileName === DEFAULT_TEMPLATE_FILE && s.selectable)?.fileName ??
    summaries.find((s) => s.selectable)?.fileName ??
    DEFAULT_TEMPLATE_FILE;
  const requestedFile = explicitTemplate || defaultChoice;
  const entry = entries.find((e) => e.fileName === requestedFile);
  if (!entry && !deps.templateLoader.readTemplateFileByName(requestedFile)) {
    return err('VALIDATION_ERROR', `Template file '${requestedFile}' is invalid or does not exist.`);
  }
  const summary = summaries.find((s) => s.fileName === requestedFile);
  if (!summary || !summary.selectable || !entry?.template) {
    const reason = summary?.errors.join('; ') || 'Template failed validation.';
    return err('VALIDATION_ERROR', `Template '${requestedFile}' cannot be used: ${reason}`);
  }

  const useCache = !options?.record && !options?.preloaded;
  const cacheKey = useCache
    ? buildTwinAnatomyCacheKey(projectId, resolvedPvId, summary.fileName, deps.reporting.getExportCountsCacheMarker?.(projectId), summary.sha256)
    : null;
  const cached = getCachedTwinAnatomy(cacheKey);
  if (cached) return ok(cached);

  const dataset = options?.preloaded?.dataset ?? loadCodingOfRecordDataset(deps, projectId, options?.protocolVersionId);
  const lockedIds = dataset.blindLockState.lockedRecordIds;
  if (options?.record && lockedIds.has(options.record)) {
    return err('UNAUTHORIZED', 'Record is withheld under an active D38 blind core-check lock.');
  }

  const provenanceById = options?.preloaded?.provenanceById
    ?? (deps.journey ? buildAnatomyProvenanceMap(deps.journey, projectId, resolvedPvId ?? undefined, dataset.items) : null);
  const includedRows = options?.preloaded?.includedRows
    ?? (provenanceById && deps.journey?.getJourneySnapshotRecordsForIds
      ? []
      : deps.reporting.getIncludedStudiesData?.(projectId, dataset.activeProtocolId ?? undefined, lockedIds) ?? []);
  const includedById = new Map(includedRows.map((r) => [r.recordId, r]));
  const activeProto = selectActiveProtocolVersion(deps.protocols.listByProject(projectId), resolvedPvId ?? undefined);
  const qaMaxTotal = computeQaMaxTotalFromProtocol(
    activeProto ? `${activeProto.prompts.stage3.systemPrompt}\n${activeProto.prompts.stage3.userPrompt}` : null,
    activeProto?.schemas.stage3,
  );

  const allScenes: SceneModel[] = dataset.items.map((it) => {
    const inc = includedById.get(it.recordId);
    const provenanceSummary = provenanceById?.get(it.recordId);
    return buildSceneModel({
      recordId: it.recordId,
      shortId: inc?.shortId ?? it.shortId,
      citationKey: inc?.citationKey ?? it.citationKey,
      title: inc?.title ?? it.title,
      year: inc?.year ?? it.year,
      codingId: it.codingRecord.id,
      coderType: it.coderType,
      codebookVersion: it.codingRecord.codebookVersion,
      payload: it.codingRecord.payload,
      derived: it.codingRecord.derived,
      qaTotal: inc?.qaTotal ?? provenanceSummary?.qaTotal ?? null,
      qaMaxTotal,
      qaBand: inc?.qaBand ?? provenanceSummary?.qaBand ?? null,
      companionRecordIds: inc?.companionRecordIds ?? it.companionRecordIds,
      template: entry.template!,
      templateFileName: summary.fileName,
      templateSha256: summary.sha256,
      ...(provenanceSummary ? { provenanceSummary } : {}),
    });
  });

  const scenes = options?.record ? allScenes.filter((s) => s.recordId === options.record) : allScenes;
  if (options?.record && scenes.length === 0) {
    return err('NOT_FOUND', `No coded study found for record '${options.record}'.`);
  }

  const response: TwinAnatomyResponseDto = {
    template: {
      fileName: summary.fileName, templateId: summary.templateId,
      templateVersion: summary.templateVersion, title: summary.title, sha256: summary.sha256,
    },
    protocolVersionId: resolvedPvId,
    activeCodebookVersion: codebook.version ?? '2.3.0',
    blindLock: {
      active: lockedIds.size > 0, preDrawLockActive: dataset.blindLockState.preDrawLockActive,
      activeSampleLocked: dataset.blindLockState.activeSampleLocked, withheldRecordCount: lockedIds.size,
    },
    scenes,
    cohort: computeCohortSummary(allScenes),
  };
  if (useCache) setCachedTwinAnatomy(cacheKey, response);
  return ok(response);
}
