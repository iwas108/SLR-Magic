import type { Result } from '../shared/result';
import { err, ok } from '../shared/result';
import type { ProtocolVersion } from './protocol-version';

export interface ProtocolDraftReferences {
  readonly runsCount: number;
  readonly stageResultsCount: number;
  readonly codingRecordsCount: number;
  readonly humanDecisionsCount: number;
  readonly childVersionsCount: number;
  readonly amendmentsCount: number;
}

export function canDiscardProtocolDraft(
  version: ProtocolVersion,
  references: ProtocolDraftReferences,
  confirmSemver?: string
): Result<void> {
  if (version.status !== 'DRAFT' || version.frozenAt !== null) {
    return err(
      'CONFLICT',
      `Protocol version v${version.semver} (id: ${version.id}) is ${version.status} and cannot be discarded.`
    );
  }

  if (confirmSemver !== undefined && confirmSemver.trim() !== version.semver) {
    return err(
      'VALIDATION_ERROR',
      `Typed version number "${confirmSemver}" does not match draft version "${version.semver}".`
    );
  }

  const refItems: Array<[number, string]> = [
    [references.runsCount, 'run(s)'],
    [references.stageResultsCount, 'stage result(s)'],
    [references.codingRecordsCount, 'coding record(s)'],
    [references.humanDecisionsCount, 'human decision(s)'],
    [references.childVersionsCount, 'child protocol version(s)'],
    [references.amendmentsCount, 'protocol amendment(s)'],
  ];

  const nonZero = refItems
    .filter(([count]) => count > 0)
    .map(([count, label]) => `${count} ${label}`);

  if (nonZero.length > 0) {
    return err(
      'CONFLICT',
      `Cannot discard draft v${version.semver} (id: ${version.id}): referenced by ${nonZero.join(', ')}.`
    );
  }

  return ok(undefined);
}
