import type { LlmProviderName } from '@/domain/screening/types';

export interface E2eProviderOption {
  readonly id: LlmProviderName;
  readonly label: string;
  readonly defaultModelsByStage: Record<'STAGE_1' | 'STAGE_2' | 'STAGE_3' | 'STAGE_4', string>;
}

export function isE2eMode(): boolean {
  return process.env.SLR_E2E === '1';
}

export function getE2eProviders(): ReadonlyArray<E2eProviderOption> {
  if (!isE2eMode()) return [];
  return [
    {
      id: 'MOCK',
      label: 'Mock (Offline)',
      defaultModelsByStage: {
        STAGE_1: 'mock-stage1',
        STAGE_2: 'mock-stage2',
        STAGE_3: 'mock-stage3',
        STAGE_4: 'mock-stage4',
      },
    },
  ];
}
