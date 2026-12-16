import type { CohortSummary } from '@/domain/visual/cohort';
import type { SceneModel } from '@/domain/visual/scene-model';
import type { PickTarget } from './three/scene-engine';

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

export type AnatomySelection = PickTarget | null;

export type AnatomyViewMode = 'single' | 'compare' | 'gallery' | 'cohort';
export type RendererMode = '3d' | '2d';
