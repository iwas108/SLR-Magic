import type { ScreeningStage } from '@/domain/screening/types';
import { err, ok, type Result } from '@/domain/shared/result';

export type ReviewType =
  | 'SYSTEMATIC_REVIEW'
  | 'SCOPING_REVIEW'
  | 'RAPID_REVIEW'
  | 'MAPPING_STUDY';

export interface EnabledStagesConfig {
  readonly stage1: boolean;
  readonly stage2: boolean;
  readonly stage3: boolean;
  readonly stage4: boolean;
  readonly snowballing?: boolean;
}

export interface ResearchQuestionItem {
  readonly id: string;
  readonly text: string;
}

export interface ProjectWorkflowConfig {
  readonly reviewType: ReviewType;
  readonly domainContext: string;
  readonly enabledStages: EnabledStagesConfig;
  readonly researchQuestions: ReadonlyArray<ResearchQuestionItem>;
  readonly starterTemplateId?: string;
  readonly updatedAt?: string;
}

export const DEFAULT_WORKFLOW_CONFIG: ProjectWorkflowConfig = {
  reviewType: 'SYSTEMATIC_REVIEW',
  domainContext: 'general',
  enabledStages: {
    stage1: true,
    stage2: true,
    stage3: true,
    stage4: true,
    snowballing: true,
  },
  researchQuestions: [],
};

const VALID_REVIEW_TYPES = new Set<string>([
  'SYSTEMATIC_REVIEW',
  'SCOPING_REVIEW',
  'RAPID_REVIEW',
  'MAPPING_STUDY',
]);

export function getReviewTypeStagePreset(
  reviewType: ReviewType
): EnabledStagesConfig {
  if (
    reviewType === 'SCOPING_REVIEW' ||
    reviewType === 'RAPID_REVIEW' ||
    reviewType === 'MAPPING_STUDY'
  ) {
    return {
      stage1: true,
      stage2: true,
      stage3: false,
      stage4: true,
      snowballing: reviewType !== 'RAPID_REVIEW',
    };
  }
  return {
    stage1: true,
    stage2: true,
    stage3: true,
    stage4: true,
    snowballing: true,
  };
}

export function formatReviewTypeLabel(reviewType: ReviewType): string {
  if (reviewType === 'SCOPING_REVIEW') return 'Scoping review';
  if (reviewType === 'RAPID_REVIEW') return 'Rapid review';
  if (reviewType === 'MAPPING_STUDY') return 'Mapping study';
  return 'Systematic review';
}

export function isStageEnabledInConfig(
  config: ProjectWorkflowConfig,
  stage: ScreeningStage
): boolean {
  if (stage === 'STAGE_1') return config.enabledStages.stage1;
  if (stage === 'STAGE_2') return config.enabledStages.stage2;
  if (stage === 'STAGE_3') return config.enabledStages.stage3;
  return config.enabledStages.stage4;
}

export function isLegacyRmnCodebook(
  codebook: { readonly fields: ReadonlyArray<{ readonly id: string }> } | null | undefined
): boolean {
  if (!codebook || !Array.isArray(codebook.fields)) return false;
  const ids = new Set(codebook.fields.map((f) => f.id));
  return (
    ids.has('system_goal') ||
    ids.has('edge_hardware') ||
    ids.has('latency_reported') ||
    ids.has('twin_label') ||
    (ids.has('hardware_units') && ids.has('runtime_measurements'))
  );
}

export function validateProjectWorkflowConfig(
  input: unknown,
  fallback: ProjectWorkflowConfig = DEFAULT_WORKFLOW_CONFIG
): Result<ProjectWorkflowConfig> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return err('VALIDATION_ERROR', 'Workflow configuration payload must be an object.');
  }
  const raw = input as Record<string, unknown>;

  const reviewTypeRaw =
    typeof raw.reviewType === 'string'
      ? raw.reviewType.trim().toUpperCase()
      : fallback.reviewType;
  if (!VALID_REVIEW_TYPES.has(reviewTypeRaw)) {
    return err('VALIDATION_ERROR', `Unsupported review type: ${reviewTypeRaw}.`);
  }
  const reviewType = reviewTypeRaw as ReviewType;

  const domainContext =
    typeof raw.domainContext === 'string'
      ? raw.domainContext.trim() || 'general'
      : fallback.domainContext;

  const rawStages =
    raw.enabledStages && typeof raw.enabledStages === 'object' && !Array.isArray(raw.enabledStages)
      ? (raw.enabledStages as Record<string, unknown>)
      : null;

  const enabledStages: EnabledStagesConfig = rawStages
    ? {
        stage1: true,
        stage2:
          typeof rawStages.stage2 === 'boolean'
            ? rawStages.stage2
            : fallback.enabledStages.stage2,
        stage3:
          typeof rawStages.stage3 === 'boolean'
            ? rawStages.stage3
            : fallback.enabledStages.stage3,
        stage4:
          typeof rawStages.stage4 === 'boolean'
            ? rawStages.stage4
            : fallback.enabledStages.stage4,
        snowballing:
          typeof rawStages.snowballing === 'boolean'
            ? rawStages.snowballing
            : (fallback.enabledStages.snowballing ?? true),
      }
    : fallback.enabledStages;

  let researchQuestions: ReadonlyArray<ResearchQuestionItem> = fallback.researchQuestions;
  if (raw.researchQuestions !== undefined) {
    if (!Array.isArray(raw.researchQuestions)) {
      return err('VALIDATION_ERROR', 'Research questions must be an array.');
    }
    const seenIds = new Set<string>();
    const parsedRqs: ResearchQuestionItem[] = [];
    for (const item of raw.researchQuestions) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        return err('VALIDATION_ERROR', 'Each research question must be an object.');
      }
      const rqObj = item as Record<string, unknown>;
      const id = typeof rqObj.id === 'string' ? rqObj.id.trim() : '';
      const text = typeof rqObj.text === 'string' ? rqObj.text.trim() : '';
      if (!id || !text) {
        return err('VALIDATION_ERROR', 'Each research question requires a non-empty ID and text.');
      }
      if (seenIds.has(id.toLowerCase())) {
        return err('VALIDATION_ERROR', `Duplicate research question ID: ${id}.`);
      }
      seenIds.add(id.toLowerCase());
      parsedRqs.push({ id, text });
    }
    researchQuestions = parsedRqs;
  }

  const starterTemplateId =
    typeof raw.starterTemplateId === 'string' && raw.starterTemplateId.trim()
      ? raw.starterTemplateId.trim()
      : fallback.starterTemplateId;

  return ok({
    reviewType,
    domainContext,
    enabledStages,
    researchQuestions,
    ...(starterTemplateId ? { starterTemplateId } : {}),
    ...(typeof raw.updatedAt === 'string' ? { updatedAt: raw.updatedAt } : {}),
  });
}
