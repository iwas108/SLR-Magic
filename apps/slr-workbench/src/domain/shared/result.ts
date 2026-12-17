export type DomainErrorCode =
  | 'VALIDATION_ERROR'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'UNAUTHORIZED';

export interface DomainFailure {
  readonly ok: false;
  readonly code: DomainErrorCode;
  readonly error: string;
  readonly details?: unknown;
}

export interface DomainSuccess<T> {
  readonly ok: true;
  readonly value: T;
}

export type Result<T> = DomainSuccess<T> | DomainFailure;

export function ok<T>(value: T): DomainSuccess<T> {
  return { ok: true, value };
}

export function err(
  code: DomainErrorCode,
  error: string,
  details?: unknown
): DomainFailure {
  return details !== undefined
    ? { ok: false, code, error, details }
    : { ok: false, code, error };
}
