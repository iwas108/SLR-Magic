import { toApiThinkingLevel } from './model-data';
import type { RunThinkingLevel, ServiceTier, ThinkingMode } from './types';

export interface InteractionsPdfInput {
  readonly mode: 'inline' | 'files';
  readonly mimeType: 'application/pdf';
  readonly base64Data?: string;
  readonly filePath?: string;
  readonly fileUri?: string;
  readonly sha256Hex: string;
  readonly sizeBytes: number;
  readonly extractedText?: string;
  readonly derivativeId?: string | null;
  readonly originalFileSha256?: string | null;
  readonly uploadedFileSha256?: string | null;
}

export interface BuildInteractionsRequestParams {
  readonly modelId: string;
  readonly systemPrompt: string;
  readonly userPrompt: string;
  readonly responseSchema: Record<string, unknown>;
  readonly thinkingLevel?: RunThinkingLevel | null;
  readonly thinkingMode?: ThinkingMode;
  readonly temperature: number;
  readonly maxOutputTokens: number;
  readonly serviceTier: ServiceTier;
  readonly stream?: boolean;
  readonly pdfDocument?: InteractionsPdfInput | null;
}

export interface BuiltInteractionsRequest {
  readonly wirePayload: {
    readonly model: string;
    readonly input: ReadonlyArray<Record<string, unknown>>;
    readonly system_instruction: string;
    readonly generation_config: {
      readonly temperature: number;
      readonly max_output_tokens: number;
      readonly thinking_level?: 'minimal' | 'low' | 'medium' | 'high';
      readonly thinking_summaries?: 'none';
    };
    readonly response_format: {
      readonly type: 'text';
      readonly mime_type: 'application/json';
      readonly schema: Record<string, unknown>;
    };
    readonly service_tier: ServiceTier;
    readonly stream?: boolean;
    readonly store: false;
  };
  readonly sanitizedRequestJson: string;
}

export function buildInteractionsRequest(
  params: BuildInteractionsRequestParams
): BuiltInteractionsRequest {
  const inputParts: Record<string, unknown>[] = [];
  const sanitizedInputParts: Record<string, unknown>[] = [];

  if (params.pdfDocument) {
    if (params.pdfDocument.mode === 'inline') {
      inputParts.push({
        type: 'document',
        mime_type: params.pdfDocument.mimeType,
        data: params.pdfDocument.base64Data ?? '',
      });
      sanitizedInputParts.push({
        type: 'document',
        mime_type: params.pdfDocument.mimeType,
        data: `[PDF_BYTES_OMITTED_SHA256:${params.pdfDocument.sha256Hex},SIZE:${params.pdfDocument.sizeBytes}]`,
      });
    } else {
      inputParts.push({
        type: 'document',
        mime_type: params.pdfDocument.mimeType,
        uri: params.pdfDocument.fileUri ?? '',
      });
      sanitizedInputParts.push({
        type: 'document',
        mime_type: params.pdfDocument.mimeType,
        uri: params.pdfDocument.fileUri ?? '',
      });
    }
  }

  inputParts.push({
    type: 'text',
    text: params.userPrompt,
  });
  sanitizedInputParts.push({
    type: 'text',
    text: params.userPrompt,
  });

  const isThinkingEnabled =
    params.thinkingMode !== 'none' &&
    params.thinkingLevel !== undefined &&
    params.thinkingLevel !== null;

  const wirePayload = {
    model: params.modelId,
    input: inputParts,
    system_instruction: params.systemPrompt,
    generation_config: {
      temperature: params.temperature,
      max_output_tokens: params.maxOutputTokens,
      ...(isThinkingEnabled
        ? {
            thinking_level: toApiThinkingLevel(params.thinkingLevel!),
            thinking_summaries: 'none' as const,
          }
        : {}),
    },
    response_format: {
      type: 'text' as const,
      mime_type: 'application/json' as const,
      schema: params.responseSchema,
    },
    service_tier: params.serviceTier,
    ...(params.stream !== undefined ? { stream: params.stream } : {}),
    store: false as const,
  };

  const sanitizedPayload = {
    ...wirePayload,
    input: sanitizedInputParts,
  };

  return {
    wirePayload,
    sanitizedRequestJson: JSON.stringify(sanitizedPayload),
  };
}
