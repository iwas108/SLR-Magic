'use client';

import React from 'react';
import { themeTokens } from '@/ui/theme/tokens';

export type AutomaticBackupPolicyOption =
  | 'OFF'
  | 'ONCE_PER_DAY'
  | 'EVERY_PRODUCTION_RUN';

export interface AutomaticBackupPolicyCardProps {
  readonly policy: AutomaticBackupPolicyOption;
  readonly saving: boolean;
  readonly onChange: (next: AutomaticBackupPolicyOption) => void;
}

export function AutomaticBackupPolicyCard({
  policy,
  saving,
  onChange,
}: AutomaticBackupPolicyCardProps): React.ReactElement {
  return (
    <div className="flex flex-col gap-2 p-3 border border-[var(--border-default)] rounded bg-[var(--bg-subtle)]">
      <label
        htmlFor="automatic-backups-select"
        className={themeTokens.classes.label}
      >
        Automatic backups
      </label>
      <select
        id="automatic-backups-select"
        data-testid="automatic-backups-select"
        value={policy}
        disabled={saving}
        onChange={(e) =>
          onChange(e.target.value as AutomaticBackupPolicyOption)
        }
        className={themeTokens.classes.input}
      >
        <option value="OFF">Off</option>
        <option value="ONCE_PER_DAY">Once per day</option>
        <option value="EVERY_PRODUCTION_RUN">Every production run</option>
      </select>
      <p className="text-xs text-[var(--text-secondary)]">
        When Off, production runs, migrations, and remediation start without
        creating a backup. Retention keeps the newest 3 backups per trigger.
      </p>
    </div>
  );
}
