import type { ProtocolStageLineage } from '@/domain/protocol/protocol-lineage';
import type { ScreeningStageUi } from '@/ui/types';
import { formatStageNumber } from '@/ui/screens/screening/NewRunFormSections';

export function formatProtocolVersionOptionLabel(
  p: {
    readonly semver: string;
    readonly status: string;
    readonly versionNumber?: number;
    readonly stageInheritance?: ProtocolStageLineage | null;
  },
  stage?: ScreeningStageUi
): string {
  const inh = stage ? p.stageInheritance?.[stage] : undefined;
  if (stage && inh && inh.status === 'inherited') {
    return `v${p.semver} (${formatStageNumber(stage)} from v${inh.sourceSemver})`;
  }
  const normStatus = (p.status || '').toLowerCase();
  if (normStatus === 'superseded') {
    return `v${p.semver} #${p.versionNumber ?? 1} (superseded)`;
  }
  if (normStatus === 'frozen') {
    return `v${p.semver} (frozen)`;
  }
  return `v${p.semver} (draft)`;
}

