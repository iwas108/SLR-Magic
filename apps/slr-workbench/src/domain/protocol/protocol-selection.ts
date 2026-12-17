import type { ProtocolVersion } from './protocol-version';

export function selectActiveProtocolVersion(
  versions: readonly ProtocolVersion[],
  preferredVersionId?: string | null
): ProtocolVersion | null {
  if (preferredVersionId) {
    const found = versions.find((v) => v.id === preferredVersionId);
    if (found) return found;
  }
  const frozen = versions.filter((v) => v.status === 'FROZEN');
  const pool = frozen.length > 0 ? frozen : versions;
  if (pool.length === 0) return null;
  return [...pool].sort((a, b) => b.versionNumber - a.versionNumber)[0]!;
}
