'use client';

import React from 'react';

interface DepartureReasonFieldProps {
  readonly value: string;
  readonly onChange: (val: string) => void;
}

export function DepartureReasonField({
  value,
  onChange,
}: DepartureReasonFieldProps): React.ReactElement {
  return (
    <div className="rounded border border-amber-500/30 bg-amber-500/10 p-2.5 space-y-1">
      <label
        className="block text-xs font-semibold text-amber-700 dark:text-amber-400"
        htmlFor="run-departure-reason"
      >
        Departure Reason (Required)
      </label>
      <p className="text-[11px] text-[var(--text-secondary)]">
        Settings depart from the project stage defaults. Please provide a reason:
      </p>
      <input
        id="run-departure-reason"
        type="text"
        required
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="e.g. Evaluating lower temperature on pilot"
        className="w-full rounded border border-[var(--border-default)] bg-[var(--bg-base)] p-1.5 text-xs"
      />
    </div>
  );
}
