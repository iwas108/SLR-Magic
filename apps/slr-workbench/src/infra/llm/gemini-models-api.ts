import type { ApiModelSummary } from '@/application/ports';

export async function listApiModelsViaRest(
  apiKey: string,
  fetchFn: typeof fetch = fetch
): Promise<ApiModelSummary[]> {
  const models: ApiModelSummary[] = [];
  let pageToken: string | undefined;

  do {
    const url = new URL('https://generativelanguage.googleapis.com/v1beta/models');
    url.searchParams.set('pageSize', '50');
    if (pageToken) url.searchParams.set('pageToken', pageToken);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    let res: Response;
    try {
      res = await fetchFn(url.toString(), {
        method: 'GET',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Gemini listModels REST error (${res.status}): ${errText}`);
    }

    const data = (await res.json()) as {
      models?: Array<{
        name: string;
        displayName?: string;
        description?: string;
        supportedGenerationMethods?: string[];
        inputTokenLimit?: number;
        outputTokenLimit?: number;
        thinking?: boolean;
        baseModelId?: string;
        version?: string;
        temperature?: number;
        maxTemperature?: number;
        topP?: number;
        topK?: number;
      }>;
      nextPageToken?: string;
    };

    for (const m of data.models ?? []) {
      models.push({
        modelId: m.name.replace(/^models\//, ''),
        name: m.name,
        displayName: m.displayName ?? null,
        description: m.description ?? null,
        supportedGenerationMethods: m.supportedGenerationMethods ?? [],
        inputTokenLimit: m.inputTokenLimit ?? null,
        outputTokenLimit: m.outputTokenLimit ?? null,
        thinking: typeof m.thinking === 'boolean' ? m.thinking : null,
        baseModelId: m.baseModelId ?? null,
        version: m.version ?? null,
        temperature: m.temperature ?? null,
        maxTemperature: m.maxTemperature ?? null,
        topP: m.topP ?? null,
        topK: m.topK ?? null,
      });
    }

    pageToken = data.nextPageToken?.trim() || undefined;
  } while (pageToken);

  return models;
}
