import { describe, expect, it } from 'vitest';
import { createContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import {
  createDraftFromParent,
  freezeProtocol,
  seedProtocolFromDocs,
} from '../use-cases/protocol-use-cases';
import {
  getEffectiveProjectStageSettings,
  initProjectStageSettings,
} from '../use-cases/stage-settings-use-cases';
import {
  diffFindsChangesForStage,
  diffProtocolVersions,
  formatStageInheritanceSummary,
} from '@/domain/protocol/protocol-diff';
import { computeProtocolStageLineage } from '@/domain/protocol/protocol-lineage';
import { executeInteractionsStreamLoop, type StreamEventPayload } from '@/infra/llm/gemini-interactions-stream';
import type { LlmGenerateRequest } from '@/application/ports/screening-ports';
import { isOutputTokenCutoff } from '../use-cases/run-cutoff-helper';
import { evaluateRetryDecision } from '@/domain/screening/retry-policy';

describe('M5.26.1 - Stage 4 Streaming, Per-Final-Segment Cut-off & v1.4.0 Lineage', () => {
  const dummyRequest: LlmGenerateRequest = {
    provider: 'GEMINI',
    modelId: 'gemini-4-argon',
    thinkingLevel: 'HIGH',
    systemPrompt: 'sys',
    userPrompt: 'usr',
    responseSchema: {},
    recordId: 'rec-1',
    attemptNumber: 1,
    stage: 'STAGE_4',
    stream: true,
    maxOutputTokens: 65536,
  };

  it('Point 2: segment 1 = 35k, segment 2 incomplete with 20k -> INCOMPLETE_RESPONSE (retried), not cut-off', async () => {
    let call = 0;
    async function* twoSegStream(): AsyncIterable<StreamEventPayload> {
      call += 1;
      yield { event_type: 'step.delta', delta: { type: 'text', text: `chunk-${call}` } };
      if (call === 1) {
        yield {
          event_type: 'interaction.complete',
          interaction: {
            id: 'seg-1',
            status: 'requires_continuation',
            continuation_token: 'tok-2',
            usage: { total_input_tokens: 1000, total_output_tokens: 35000, total_thought_tokens: 0 },
          },
        };
      } else {
        yield {
          event_type: 'interaction.complete',
          interaction: {
            id: 'seg-2',
            status: 'incomplete',
            finish_reason: 'OTHER',
            usage: { total_input_tokens: 1000, total_output_tokens: 20000, total_thought_tokens: 0 },
          },
        };
      }
    }

    const res = await executeInteractionsStreamLoop({
      request: dummyRequest,
      createStreamFn: async () => twoSegStream(),
      timeoutMs: 1_800_000,
    });

    expect(res.segments).toBe(2);
    expect(res.status).toBe('incomplete');
    expect(res.outputTokens).toBe(55000); // summed across segments for telemetry and billing
    expect(res.lastSegmentOutputTokens).toBe(20000); // final segment alone
    expect(res.lastSegmentFinishReason).toBe('OTHER');

    // 99% test applied to final segment alone (20,000 tokens against 65,536 limit = 30.5% < 99%)
    const isCutoff = isOutputTokenCutoff({
      status: res.status,
      finishReason: res.finishReason,
      outputTokens: res.outputTokens,
      lastSegmentOutputTokens: res.lastSegmentOutputTokens,
      lastSegmentFinishReason: res.lastSegmentFinishReason,
      maxOutputTokens: 65536,
    });
    expect(isCutoff).toBe(false);

    // Routes to INCOMPLETE_RESPONSE and triggers retry
    const retryDecision = evaluateRetryDecision({
      attemptNumber: 1,
      maxAttempts: 3,
      errorCodeOrStatus: 'INCOMPLETE_RESPONSE',
    });
    expect(retryDecision.shouldRetry).toBe(true);
  });

  it('Point 3: draft made from v1.4.0 takes project STAGE_4 settings (65,536 streaming), diff shows change, visible before freeze', async () => {
    const container = await createContainer({ dbPath: ':memory:' });
    try {
      const p = createProject(container, { name: 'v1.4.0 Lineage Project' });
      if (!p.ok) throw new Error('project failed');
      const projectId = p.value.id;

      // 1. Initialize project stage settings including STAGE_4 defaults (or migration)
      const initSettings = initProjectStageSettings(container, projectId);
      expect(initSettings.stage4.maxOutputTokens).toBe(65536);
      expect(initSettings.stage4.stream).toBe(true);
      expect(initSettings.stage4.modelId).toBe('gemini-4-argon');

      // 2. Simulate v1.4.0: frozen protocol with NO stage4 in snapshot (only stage1 and stages24)
      const seeded = seedProtocolFromDocs(container, projectId);
      if (!seeded.ok) throw new Error('seed failed');
      const frozenRes = freezeProtocol(container, projectId, seeded.value.id);
      if (!frozenRes.ok) throw new Error('freeze failed');

      // Strip stage4 from the frozen version's snapshot to represent v1.4.0 exactly
      const v140Raw = container.protocols.findById(projectId, frozenRes.value.id)!;
      const v140SnapshotWithoutStage4 = {
        stage1: v140Raw.stageSettingsSnapshot!.stage1,
        stages24: v140Raw.stageSettingsSnapshot!.stages24,
      };

      container.sqlite
        .prepare(
          'UPDATE protocol_versions SET semver = ?, stage_settings_snapshot_json = ?, stage_fingerprints_json = NULL, hash_scheme = 1 WHERE id = ?'
        )
        .run('1.4.0', JSON.stringify(v140SnapshotWithoutStage4), v140Raw.id);

      const v140 = container.protocols.findById(projectId, v140Raw.id)!;

      // Verify v1.4.0 snapshot has no stage4
      expect(v140.stageSettingsSnapshot?.stage4).toBeUndefined();

      // 3. Create a new draft from v1.4.0
      const draftRes = createDraftFromParent(container, projectId, v140.id, {
        bumpKind: 'minor',
        changeNote: 'Draft made from v1.4.0 with Stage 4 streaming support',
      });
      expect(draftRes.ok).toBe(true);
      if (!draftRes.ok) return;

      const draft = container.protocols.findById(projectId, draftRes.value.id)!;

      // 4. Draft takes project's current STAGE_4 settings (65,536, streaming on)
      expect(draft.stageSettingsSnapshot?.stage4).toBeDefined();
      expect(draft.stageSettingsSnapshot?.stage4?.modelId).toBe('gemini-4-argon');
      expect(draft.stageSettingsSnapshot?.stage4?.maxOutputTokens).toBe(65536);
      expect(draft.stageSettingsSnapshot?.stage4?.stream).toBe(true);
      expect(draft.stageSettingsSnapshot?.stage4?.serviceTier).toBe('flex');
      expect(draft.hashScheme).toBe(2);

      // 5. Protocol diff against parent v1.4.0 shows the Stage 4 settings change
      const diff = diffProtocolVersions(v140, draft);
      expect(diff.identical).toBe(false);
      const stage4Change = diff.changes.find(
        (c) => c.section === 'stage_settings' && c.target === 'STAGE_4.settings'
      );
      expect(stage4Change).toBeDefined();
      expect(stage4Change?.changeType).toBe('MODIFIED');
      expect(stage4Change?.summary).toContain('model: gemini-4-argon');
      expect(stage4Change?.summary).toContain('tokens: 65536');
      expect(stage4Change?.summary).toContain('stream: true');

      expect(diffFindsChangesForStage(diff, 'STAGE_4')).toBe(true);

      // 6. Lineage reports own (changed: settings) without false warning
      const lineage = computeProtocolStageLineage(draft, v140);
      expect(lineage.STAGE_4.status).toBe('own');
      expect(lineage.STAGE_4.reason).toBe('own (changed: settings)');

      const summary = formatStageInheritanceSummary(draft, v140);
      expect(summary).toContain('• Stage 4: own (changed: settings)');
      expect(summary).not.toContain('warning: fingerprint differs from parent but Diff & Export detects no changes');

      // 7. Researcher can see Stage 4 settings on protocol page before freezing
      const effectiveS4 = getEffectiveProjectStageSettings(container, projectId, 'STAGE_4');
      expect(effectiveS4.ok).toBe(true);
      if (effectiveS4.ok) {
        expect(effectiveS4.value.stream).toBe(true);
        expect(effectiveS4.value.maxOutputTokens).toBe(65536);
        expect(effectiveS4.value.modelId).toBe('gemini-4-argon');
      }
    } finally {
      container.close();
    }
  });
});
