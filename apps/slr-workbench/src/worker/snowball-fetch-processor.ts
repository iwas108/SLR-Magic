import type { AppContainer } from '@/infra/container';
import type { GeminiRequestRecord } from '@/domain/worker/gemini-requests-types';
import { fetchSecondSourceCitations } from '@/application/use-cases/snowball-second-source-use-cases';

export async function processSnowballFetchRequest(
  container: AppContainer,
  request: GeminiRequestRecord
): Promise<void> {
  const finishIso = () => container.clock.nowIso();
  if (!request.projectId) {
    container.geminiRequests.failRequest(
      request.id,
      'VALIDATION_ERROR',
      'Project ID is required for second-source citation fetch.',
      finishIso()
    );
    return;
  }

  let seedRecordIds: ReadonlyArray<string> | undefined;
  try {
    const parsed = JSON.parse(request.payloadJson) as {
      seedRecordIds?: ReadonlyArray<string>;
    };
    seedRecordIds = parsed.seedRecordIds;
  } catch {
    seedRecordIds = undefined;
  }

  const res = await fetchSecondSourceCitations(container, request.projectId, {
    seedRecordIds,
  });
  if (res.ok) {
    container.geminiRequests.completeRequest(
      request.id,
      JSON.stringify(res.value),
      finishIso()
    );
  } else {
    container.geminiRequests.failRequest(
      request.id,
      res.code,
      res.error,
      finishIso()
    );
  }
}
