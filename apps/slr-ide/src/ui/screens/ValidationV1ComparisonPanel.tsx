'use client';

import React, { useRef, useState } from 'react';
import {
  type DisagreementLabel,
  type V1ComparisonItem,
  type V1ComparisonReport,
} from '@/domain/validation/types';
import { ValidationV1ComparisonRow } from './validation/ValidationV1ComparisonRow';

function escapeCsvCell(val: string): string {
  if (/[",\n\r]/.test(val)) return `"${val.replace(/"/g, '""')}"`;
  return val;
}

export function ValidationV1ComparisonPanel(props: {
  readonly stage1Report: V1ComparisonReport;
  readonly stage2Report: V1ComparisonReport;
  readonly busy: boolean;
  readonly onClassifyDisagreement: (params: {
    recordId: string;
    stage: 'STAGE_1' | 'STAGE_2';
    disagreementLabel?: DisagreementLabel;
    notes?: string;
  }) => Promise<boolean | void>;
}): React.ReactElement {
  const [stage, setStage] = useState<'STAGE_1' | 'STAGE_2'>('STAGE_1');
  const [filter, setFilter] = useState<'ALL' | 'DISAGREEMENTS'>('ALL');
  const [notesByRecordId, setNotesByRecordId] = useState<Record<string, string>>({});
  const [statusByRecordId, setStatusByRecordId] = useState<
    Record<string, 'idle' | 'saving' | 'saved' | 'error'>
  >({});
  const [focusedRecordId, setFocusedRecordId] = useState<string | null>(null);

  const timersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const lastSavedRef = useRef<Record<string, string>>({});

  const report = stage === 'STAGE_1' ? props.stage1Report : props.stage2Report;
  const disagreementsOnly = report.items.filter((i) => !i.isAgreement);
  const totalDisagreements = disagreementsOnly.length;
  const filtered = filter === 'DISAGREEMENTS' ? disagreementsOnly : report.items;
  const displayedItems = [...filtered].sort(
    (a, b) =>
      a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true }) ||
      a.recordId.localeCompare(b.recordId)
  );

  const triggerSave = async (
    item: V1ComparisonItem,
    noteText: string,
    label?: DisagreementLabel
  ) => {
    setStatusByRecordId((prev) => ({ ...prev, [item.recordId]: 'saving' }));
    try {
      const res = await props.onClassifyDisagreement({
        recordId: item.recordId,
        stage,
        disagreementLabel: label ?? item.disagreementLabel ?? undefined,
        notes: noteText,
      });
      if (res === false) {
        setStatusByRecordId((prev) => ({ ...prev, [item.recordId]: 'error' }));
      } else {
        lastSavedRef.current[item.recordId] = noteText;
        setStatusByRecordId((prev) => ({ ...prev, [item.recordId]: 'saved' }));
      }
    } catch {
      setStatusByRecordId((prev) => ({ ...prev, [item.recordId]: 'error' }));
    }
  };

  const handleNoteChange = (item: V1ComparisonItem, val: string) => {
    setNotesByRecordId((prev) => ({ ...prev, [item.recordId]: val }));
    if (timersRef.current[item.recordId]) {
      clearTimeout(timersRef.current[item.recordId]);
    }
    timersRef.current[item.recordId] = setTimeout(() => {
      void triggerSave(item, val);
    }, 1000);
  };

  const handleNoteBlur = (item: V1ComparisonItem) => {
    setFocusedRecordId(null);
    if (timersRef.current[item.recordId]) {
      clearTimeout(timersRef.current[item.recordId]);
      delete timersRef.current[item.recordId];
    }
    const current = notesByRecordId[item.recordId] ?? item.notes ?? '';
    const lastSaved = lastSavedRef.current[item.recordId] ?? item.notes ?? '';
    if (current !== lastSaved) {
      void triggerSave(item, current);
    }
  };

  const handleClassificationClick = (item: V1ComparisonItem, label: DisagreementLabel) => {
    if (timersRef.current[item.recordId]) {
      clearTimeout(timersRef.current[item.recordId]);
      delete timersRef.current[item.recordId];
    }
    const current = notesByRecordId[item.recordId] ?? item.notes ?? '';
    void triggerSave(item, current, label);
  };

  const handleExportCsv = () => {
    const headers = [
      'Record_ID',
      'Title',
      'Stage',
      'v1_Decision',
      'v1_Exclusion_Code',
      'v2_Decision',
      'v2_Primary_Code',
      'Agreement',
      'Classification',
      'Notes',
    ];
    const rows = report.items.map((i) => [
      i.recordId,
      i.title,
      i.stage,
      i.v1Decision,
      i.v1ExclusionCode ?? '',
      i.v2Decision,
      i.v2PrimaryCode ?? '',
      i.isAgreement ? 'YES' : 'NO',
      i.disagreementLabel ?? '',
      (notesByRecordId[i.recordId] ?? i.notes ?? '').trim(),
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.map(escapeCsvCell).join(','))].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `v1_comparison_${stage.toLowerCase()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      tabIndex={0}
      role="region"
      aria-label="Reference (v1) vs Current (v2) Comparison"
      className="flex flex-col gap-5 p-5 overflow-y-auto h-full focus:outline-none focus:ring-1 focus:ring-accent"
    >
      <section className="border border-default rounded p-4 bg-surface flex flex-col gap-3 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-default pb-3">
          <div className="flex items-center gap-3">
            <h2 className="text-base font-semibold text-primary">
              Reference (v1) vs Current (v2) Comparison
            </h2>
            <select
              aria-label="Reference Comparison Stage"
              value={stage}
              onChange={(e) => setStage(e.target.value as 'STAGE_1' | 'STAGE_2')}
              className="border border-default rounded px-2.5 py-1 text-xs bg-surface text-primary font-medium"
            >
              <option value="STAGE_1">Stage 1</option>
              <option value="STAGE_2">Stage 2</option>
            </select>
            <div className="flex items-center gap-1.5 ml-2">
              <button
                type="button"
                onClick={() => setFilter('ALL')}
                className={`px-2 py-0.5 rounded text-xs border font-medium cursor-pointer ${filter === 'ALL' ? 'bg-accent text-accent-contrast border-accent font-semibold' : 'bg-surface text-secondary border-default hover:text-primary'}`}
              >
                All records ({report.items.length})
              </button>
              <button
                type="button"
                onClick={() => setFilter('DISAGREEMENTS')}
                className={`px-2 py-0.5 rounded text-xs border font-medium cursor-pointer ${filter === 'DISAGREEMENTS' ? 'bg-accent text-accent-contrast border-accent font-semibold' : 'bg-surface text-secondary border-default hover:text-primary'}`}
              >
                Disagreements ({totalDisagreements})
              </button>
            </div>
            <button
              type="button"
              onClick={handleExportCsv}
              className="border border-default rounded px-2 py-0.5 text-xs bg-surface text-secondary hover:text-primary hover:bg-subtle font-medium cursor-pointer"
            >
              Export CSV
            </button>
          </div>

          <div className="text-xs text-secondary font-medium">
            <span data-identifier="agreement-wilson">
              Agreement {(report.agreement.percentAgreement * 100).toFixed(1)} %
              {report.agreement.percentAgreementCi95 && (
                <> (95 % CI: {(report.agreement.percentAgreementCi95.lower * 100).toFixed(1)}–{(report.agreement.percentAgreementCi95.upper * 100).toFixed(1)} %)</>
              )}
            </span>
            <span className="mx-2">&middot;</span>
            <span>&kappa; {report.agreement.cohensKappa !== null ? report.agreement.cohensKappa.toFixed(2) : 'n/a'}</span>
            <span className="mx-2">&middot;</span>
            <span>
              {totalDisagreements} disagreements:{' '}
              {report.disagreementCounts.INTENDED_D1_D5} intended change,{' '}
              {report.disagreementCounts.PROMPT_ERROR} prompt error,{' '}
              {report.disagreementCounts.V1_ERROR} v1 decision wrong,{' '}
              {report.disagreementCounts.UNCLASSIFIED} not yet classified
            </span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-default text-muted select-none">
                <th className="py-2 px-2.5 font-semibold">Record</th>
                <th className="py-2 px-2.5 font-semibold">Title</th>
                <th className="py-2 px-2.5 font-semibold">v1 Decision</th>
                <th className="py-2 px-2.5 font-semibold">v2 Decision</th>
                <th className="py-2 px-2.5 font-semibold">Classification &amp; Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-default">
              {displayedItems.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-4 px-2.5 text-center text-muted">
                    No records found for {stage === 'STAGE_1' ? 'Stage 1' : 'Stage 2'} ({filter === 'DISAGREEMENTS' ? 'disagreements only' : 'all records'}).
                  </td>
                </tr>
              ) : (
                displayedItems.map((item) => (
                  <ValidationV1ComparisonRow
                    key={item.recordId}
                    item={item}
                    currentNote={notesByRecordId[item.recordId] ?? item.notes ?? ''}
                    status={statusByRecordId[item.recordId] ?? 'idle'}
                    isFocused={focusedRecordId === item.recordId}
                    busy={props.busy}
                    onFocus={() => setFocusedRecordId(item.recordId)}
                    onBlur={() => handleNoteBlur(item)}
                    onNoteChange={(val) => handleNoteChange(item, val)}
                    onRetrySave={() => void triggerSave(item, notesByRecordId[item.recordId] ?? item.notes ?? '')}
                    onClassificationClick={(label) => handleClassificationClick(item, label)}
                  />
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
