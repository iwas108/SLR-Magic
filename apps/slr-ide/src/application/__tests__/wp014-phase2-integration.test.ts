import { describe, expect, it } from 'vitest';
import type { ModelProfile } from '@slr-magic/contracts';
import type { LlmGenerateRequest, LlmGenerateResponse, LlmProviderPort } from '@/application/ports';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import {
  listModelConsistencyRuns,
  runSameClassConsistencyEvaluation,
} from '../use-cases/model-consistency-use-cases';
import { reextractFileToV3 } from '../use-cases/fulltext-reextract-v3';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { validateCreateRunInput } from '@/domain/screening/run-input-validator';
import { createContainer } from '@/infra/container';

describe('WP-014 Phase 2 Integration & Stress Tests', () => {
  it('allows $0 budget for local engines in validateCreateRunInput while enforcing > 0 for cloud providers', () => {
    const ollamaOk = validateCreateRunInput({
      protocolStatus: 'FROZEN',
      stage: 'STAGE_2',
      runKind: 'PRODUCTION',
      provider: 'OLLAMA',
      modelId: 'qwen2.5:32b',
      thinkingLevel: 'LOW',
      concurrency: 2,
      minDelayMs: 0,
      budgetCapUsd: 0,
      targetRecordCount: 5,
    });
    expect(ollamaOk.ok).toBe(true);

    const openAiBad = validateCreateRunInput({
      protocolStatus: 'FROZEN',
      stage: 'STAGE_2',
      runKind: 'PRODUCTION',
      provider: 'OPENAI',
      modelId: 'gpt-4o',
      thinkingLevel: 'LOW',
      concurrency: 2,
      minDelayMs: 0,
      budgetCapUsd: 0,
      targetRecordCount: 5,
    });
    expect(openAiBad.ok).toBe(false);
  });

  it('runs [Page N] v3 extraction, K=3 same-class consistency with failures/malformed JSON, strict proposal isolation, and cross-project scoping', async () => {
    const fakeProvider: LlmProviderPort = {
      async generate(request: LlmGenerateRequest): Promise<LlmGenerateResponse> {
        if (request.modelId === 'llama3.3:70b' && request.recordId === 'rec-b') {
          return {
            status: 'error',
            rawResponseText: '',
            inputTokens: null,
            outputTokens: null,
            thinkingTokens: null,
            durationMs: 25,
            errorCode: 'TIMEOUT',
            errorMessage: 'Local inference timed out',
            retryable: true,
          };
        }
        if (request.modelId === 'gemma3:27b' && request.recordId === 'rec-b') {
          return {
            status: 'completed',
            rawResponseText: '<think>confused</think>NOT VALID JSON AT ALL',
            inputTokens: 120,
            outputTokens: 30,
            thinkingTokens: 10,
            durationMs: 120,
          };
        }

        const isPaperA = request.userPrompt.includes('ESP32 microcontroller');
        const isPaperC = request.userPrompt.includes('Cloud-only telemetry');
        const decision = isPaperC ? 'EXCLUDE' : 'INCLUDE';
        const quoteText = isPaperA
          ? 'ESP32 microcontroller with 4MB RAM'
          : isPaperC
            ? 'Cloud-only telemetry without edge execution'
            : 'Raspberry Pi 4 edge twin';

        return {
          status: 'completed',
          rawResponseText: `<think>Verified against [Page 1]</think>${JSON.stringify({
            decision,
            rationale: 'Meets inclusion criteria.',
            extracted: { platform: isPaperA ? 'ESP32' : 'RPi4' },
            quotes: [{ fieldKey: 'hardware', pageNumber: 1, quoteText }],
          })}`,
          inputTokens: 300,
          outputTokens: 60,
          thinkingTokens: 15,
          durationMs: 250,
          costUsd: 0,
        };
      },
    };

    const container = await createContainer({
      dbPath: ':memory:',
      llmProvider: fakeProvider,
    });
    try {
      const p1 = createProject(container, { name: 'Phase 2 Primary' });
      const p2 = createProject(container, { name: 'Isolated Secondary' });
      if (!p1.ok || !p2.ok) throw new Error('Project creation failed');

      const seed = seedProtocolFromDocs(container, p1.value.id);
      if (!seed.ok) throw new Error('Protocol seed failed');

      const recA = createManualRecord(container, p1.value.id, {
        title: 'Paper A',
        authors: 'Author A',
        year: '2025',
        doi: '10.1000/a',
        abstract: 'Abstract A',
      });
      if (!recA.ok || !recA.value.recordId) throw new Error('Manual record creation failed');
      const recAId = recA.value.recordId;

      // Attach file for Paper A and run idempotent [Page N] v3 extraction
      container.fulltexts.insertFileWithTextsAndEvent(
        p1.value.id,
        {
          id: 'file-a',
          projectId: p1.value.id,
          recordId: recAId,
          relativePath: 'pdfs/paper-a.pdf',
          fileName: 'paper-a.pdf',
          fileSha256: 'abc123',
          sizeBytes: 1024,
          pageCount: 1,
          matchedBy: 'MANUAL',
          createdAt: '2026-12-10T10:00:00Z',
        },
        [],
        {
          id: 'ev-a',
          projectId: p1.value.id,
          recordId: recAId,
          status: 'RETRIEVED',
          source: 'MANUAL',
          notRetrievedReason: null,
          fileId: 'file-a',
          detailJson: '{}',
          createdAt: '2026-12-10T10:00:00Z',
        }
      );

      const v3Res = await reextractFileToV3(container, {
        projectId: p1.value.id,
        fileId: 'file-a',
        pageItems: [
          {
            pageNumber: 1,
            pageWidth: 600,
            items: [
              { str: 'We deploy on ESP32 microcontroller with 4MB RAM.', width: 450, height: 10, transform: [10, 0, 0, 10, 40, 700] },
            ],
          },
        ],
      });
      expect(v3Res.ok).toBe(true);
      if (v3Res.ok) {
        expect(v3Res.value.extractorVersion).toBe(3);
        expect(v3Res.value.taggedDocument).toContain('[Page 1]');
      }

      const profiles: ModelProfile[] = [
        { id: 'qwen-32b', label: 'Qwen 32B', provider: 'OLLAMA', modelId: 'qwen2.5:32b', peerClass: 'local-30b', contextWindowTokens: 8192, maxOutputTokens: 1024, temperature: 0, supportsVision: false, inputUsdPerMtok: 0, outputUsdPerMtok: 0 },
        { id: 'gemma-27b', label: 'Gemma 27B', provider: 'LOCAL_OPENAI', modelId: 'gemma3:27b', peerClass: 'local-30b', contextWindowTokens: 8192, maxOutputTokens: 1024, temperature: 0, supportsVision: true, inputUsdPerMtok: 0, outputUsdPerMtok: 0 },
        { id: 'llama-70b', label: 'Llama 70B', provider: 'OLLAMA', modelId: 'llama3.3:70b', peerClass: 'local-30b', contextWindowTokens: 8192, maxOutputTokens: 1024, temperature: 0, supportsVision: false, inputUsdPerMtok: 0, outputUsdPerMtok: 0 },
      ];

      // Draft protocol must fail cleanly
      const draftCheck = await runSameClassConsistencyEvaluation(container, {
        projectId: p1.value.id,
        protocolVersionId: seed.value.id,
        stage: 2,
        paperIds: [recAId],
        profiles,
        systemPrompt: 'Screen.',
        responseSchema: {},
      });
      expect(draftCheck.ok).toBe(false);

      const frozen = freezeProtocol(container, p1.value.id, seed.value.id);
      if (!frozen.ok) throw new Error('Freeze failed');

      const consistencyRes = await runSameClassConsistencyEvaluation(container, {
        projectId: p1.value.id,
        protocolVersionId: seed.value.id,
        stage: 2,
        paperIds: [recAId, 'rec-b', 'rec-c'],
        profiles,
        systemPrompt: 'Screen.',
        responseSchema: {},
        fallbackTextByPaperId: {
          'rec-b': 'Raspberry Pi 4 edge twin benchmark',
          'rec-c': 'Cloud-only telemetry without edge execution',
        },
        concurrency: 3,
      });
      expect(consistencyRes.ok).toBe(true);
      if (!consistencyRes.ok) return;

      expect(consistencyRes.value.proposals).toHaveLength(9);
      expect(consistencyRes.value.proposals.every((p) => p.authority === 'PROPOSAL')).toBe(true);
      expect(consistencyRes.value.proposals.every((p) => p.costUsd === 0)).toBe(true);
      expect(consistencyRes.value.report.overallQuoteGroundingRate).toBe(1);
      expect(consistencyRes.value.report.krippendorffAlpha).toBe(1);

      // Verify zero AI bypass into human_decisions or hitl_decisions
      const humanCount = (
        container.sqlite.prepare('SELECT COUNT(*) AS cnt FROM human_decisions WHERE project_id = ?').get(p1.value.id) as { cnt: number }
      ).cnt;
      const hitlCount = (
        container.sqlite.prepare('SELECT COUNT(*) AS cnt FROM hitl_decisions WHERE project_id = ?').get(p1.value.id) as { cnt: number }
      ).cnt;
      expect(humanCount).toBe(0);
      expect(hitlCount).toBe(0);

      // Verify strict cross-project isolation
      const p1Runs = listModelConsistencyRuns(container, p1.value.id, seed.value.id, 2);
      const p2Runs = listModelConsistencyRuns(container, p2.value.id, seed.value.id, 2);
      expect(p1Runs.ok && p1Runs.value).toHaveLength(1);
      expect(p2Runs.ok && p2Runs.value).toHaveLength(0);
    } finally {
      container.close();
    }
  });
});
