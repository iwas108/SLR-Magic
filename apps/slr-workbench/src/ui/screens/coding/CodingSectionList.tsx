'use client';

import React, { useMemo } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { isStage4FieldItemList, type Stage4FieldEntry } from '@/domain/coding/types';
import type { CodebookFieldDef } from '@/domain/coding/validate';
import { formatSectionLabel } from '@/ui/lib/enum-labels';

function isFieldEntryCoded(fieldDef: CodebookFieldDef, entry: Stage4FieldEntry | undefined): boolean {
  if (!entry) return false;
  if (fieldDef.type === 'item_list' && isStage4FieldItemList(entry)) {
    return entry.status === 'NR' || entry.items.length > 0;
  }
  if ('codes' in entry && Array.isArray(entry.codes)) {
    return entry.codes.length > 0;
  }
  const rec = entry as unknown as Record<string, unknown>;
  if (rec.status === 'NR') return true;
  if (typeof rec.value === 'boolean') return true;
  if (typeof rec.value === 'number' && Number.isFinite(rec.value)) return true;
  if (typeof rec.value === 'string' && rec.value.trim().length > 0) return true;
  return Boolean(rec.single_run);
}

export interface CodingSectionListProps {
  readonly fields: readonly CodebookFieldDef[];
  readonly draftFields: Readonly<Record<string, Stage4FieldEntry>>;
  readonly collapsedSections: ReadonlySet<string>;
  readonly onToggleSection: (sectionKey: string) => void;
  readonly renderField: (fieldDef: CodebookFieldDef) => React.ReactNode;
}

export function CodingSectionList({
  fields,
  draftFields,
  collapsedSections,
  onToggleSection,
  renderField,
}: CodingSectionListProps): React.ReactElement {
  const { sections, codedTotal, fieldTotal } = useMemo(() => {
    const groups = new Map<string, CodebookFieldDef[]>();
    let coded = 0;
    for (const f of fields) {
      const key = f.section?.trim() || 'General';
      const list = groups.get(key) ?? [];
      list.push(f);
      groups.set(key, list);
      if (isFieldEntryCoded(f, draftFields[f.id])) coded += 1;
    }
    return {
      sections: Array.from(groups.entries()).map(([key, sectionFields]) => ({
        key,
        fields: sectionFields,
        codedCount: sectionFields.filter((f) => isFieldEntryCoded(f, draftFields[f.id])).length,
      })),
      codedTotal: coded,
      fieldTotal: fields.length,
    };
  }, [fields, draftFields]);

  const pct = fieldTotal > 0 ? Math.round((codedTotal / fieldTotal) * 100) : 0;

  return (
    <div className="space-y-3">
      {fieldTotal > 0 && (
        <div
          data-testid="coding-field-progress"
          className="p-2.5 rounded border border-default bg-subtle space-y-1.5"
        >
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-primary">Field Completion</span>
            <span className="font-mono text-muted">
              {codedTotal} / {fieldTotal} coded ({pct}%)
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-surface border border-default overflow-hidden">
            <div
              className="h-full bg-accent transition-all duration-200"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      )}

      {sections.map((sec) => {
        const isCollapsed = collapsedSections.has(sec.key);
        return (
          <div key={sec.key} className="space-y-2.5">
            {sections.length > 1 && (
              <button
                type="button"
                aria-expanded={!isCollapsed}
                onClick={() => onToggleSection(sec.key)}
                className="w-full flex items-center justify-between px-2.5 py-1.5 rounded border border-default bg-subtle hover:bg-surface text-xs font-semibold text-primary cursor-pointer"
              >
                <span className="flex items-center gap-1.5">
                  {isCollapsed ? (
                    <ChevronRight className="h-3.5 w-3.5 text-muted" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5 text-muted" />
                  )}
                  <span>{formatSectionLabel(sec.key)}</span>
                </span>
                <span className="font-mono text-xs text-muted px-1.5 py-0.5 rounded bg-surface border border-default">
                  {sec.codedCount}/{sec.fields.length}
                </span>
              </button>
            )}
            {!isCollapsed && (
              <div className="space-y-3">
                {sec.fields.map((fieldDef) => renderField(fieldDef))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
