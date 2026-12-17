import { describe, expect, it } from 'vitest';
import stageDefaults from '../../../config/stage-settings-defaults.json';
import {
  getStageGroupByStage,
  isStageGroup,
} from '../screening/stage-settings-types';

describe('Stage Settings Domain Types', () => {
  it('validates stage group types and default stage group settings from config', () => {
    expect(isStageGroup('STAGE_1')).toBe(true);
    expect(isStageGroup('STAGES_2_4')).toBe(true);
    expect(isStageGroup('INVALID')).toBe(false);

    expect(getStageGroupByStage('STAGE_1')).toBe('STAGE_1');
    expect(getStageGroupByStage('STAGE_2')).toBe('STAGES_2_4');
    expect(getStageGroupByStage('STAGE_3')).toBe('STAGES_2_4');

    const s1 = stageDefaults.STAGE_1;
    expect(s1.modelId).toBe('gemini-3.8-flash');
    expect(s1.serviceTier).toBe('flex');
    expect(s1.thinkingLevel).toBe('HIGH');
    expect(s1.maxOutputTokens).toBe(16384);

    const s24 = stageDefaults.STAGES_2_4;
    expect(s24.modelId).toBe('gemini-4-argon');
    expect(s24.serviceTier).toBe('flex');
    expect(s24.thinkingLevel).toBe('HIGH');
    expect(s24.maxOutputTokens).toBe(32768);
  });
});
