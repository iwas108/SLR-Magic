import { describe, expect, it } from 'vitest';
import { createContainer } from '../../infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { updateProjectStageSettings } from '../use-cases/stage-settings-use-cases';

describe('Gemini Batch Stage Settings parity', () => {
  it('allows saving serviceTier=batch across STAGE_1, STAGES_2_4, and STAGE_4 with non-streaming token cap', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    container.screening.insertApiModelsSnapshot([
      {
        name: 'models/gemini-3.8-flash',
        modelId: 'gemini-3.8-flash',
        displayName: 'Gemini 3.8 Flash',
        description: 'Test model',
        inputTokenLimit: 1000000,
        outputTokenLimit: 65536,
        thinking: true,
        supportedGenerationMethods: ['generateContent'],
      },
    ]);
    const projRes = createProject(container, { name: 'Batch Parity Test' });
    expect(projRes.ok).toBe(true);
    if (!projRes.ok) return;
    const projectId = projRes.value.id;

    for (const stageGroup of ['STAGE_1', 'STAGES_2_4', 'STAGE_4'] as const) {
      const res = updateProjectStageSettings(container, projectId, stageGroup, {
        modelId: 'gemini-3.8-flash',
        serviceTier: 'batch',
        thinkingLevel: 'MEDIUM',
        maxOutputTokens: 32768,
        stream: false,
        changeReason: `Enable batch for ${stageGroup}`,
      });
      expect(res.ok ? null : res.error).toBeNull();
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.value.serviceTier).toBe('batch');
        expect(res.value.maxOutputTokens).toBe(32768);
        expect(res.value.stream).toBe(false);
      }
    }

    container.close();
  });
});
