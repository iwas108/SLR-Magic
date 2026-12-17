import type { ZodType } from 'zod';
import type { DomainErrorCode, DomainFailure, Result } from '@/domain/shared/result';

const STATUS_BY_CODE: Record<DomainErrorCode, number> = {
  VALIDATION_ERROR: 400,
  UNAUTHORIZED: 401,
  NOT_FOUND: 404,
  CONFLICT: 409,
};

/** Maps a use-case failure onto the `{ error, code }` envelope with an HTTP status. */
export function failureResponse(failure: DomainFailure): Response {
  return Response.json(
    { error: failure.error, code: failure.code },
    { status: STATUS_BY_CODE[failure.code] }
  );
}

export function badRequest(message: string): Response {
  return Response.json({ error: message, code: 'VALIDATION_ERROR' }, { status: 400 });
}

export function notFound(message: string): Response {
  return Response.json({ error: message, code: 'NOT_FOUND' }, { status: 404 });
}

/** Wraps a successful value as `{ ...value }` JSON, or maps a failure to its status. */
export function resultResponse<T extends object>(
  result: Result<T>,
  status = 200
): Response {
  if (!result.ok) return failureResponse(result);
  return Response.json(result.value, { status });
}

export async function readJsonBody(request: Request): Promise<unknown> {
  return request.json().catch(() => null);
}

/** Parses a JSON request body with a Zod schema; returns a 400 `Response` on failure. */
export async function parseBody<T>(
  request: Request,
  schema: ZodType<T>
): Promise<{ readonly ok: true; readonly data: T } | { readonly ok: false; readonly response: Response }> {
  const raw = await readJsonBody(request);
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((i) => `${i.path.join('.') || 'body'}: ${i.message}`)
      .join('; ');
    return { ok: false, response: badRequest(`Invalid request body: ${detail}`) };
  }
  return { ok: true, data: parsed.data };
}
