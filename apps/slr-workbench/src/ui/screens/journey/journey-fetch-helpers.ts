import { getWorkbenchSearchParams } from '@/ui/lib/workbench-mode';
import {
  buildInitialJourneyState,
  DEFAULT_JOURNEY_FILTERS,
  type JourneyUiFilters,
} from './journey-types';

export function readInitialJourneyFromUrl(): {
  filters: JourneyUiFilters;
  recordId: string | null;
  focusStage: 'stage3' | 'stage4' | null;
} {
  if (typeof window === 'undefined') return { filters: DEFAULT_JOURNEY_FILTERS, recordId: null, focusStage: null };
  const sp = getWorkbenchSearchParams();
  const rawFocus = sp.get('focus');
  const focusStage = rawFocus === 'stage3' || rawFocus === 'stage4' ? rawFocus : null;
  const base = buildInitialJourneyState({
    bucket: sp.get('bucket'),
    scope: sp.get('scope'),
    arm: sp.get('arm'),
    status: sp.get('status'),
    recordId: sp.get('recordId') ?? sp.get('record'),
    qaBand: sp.get('qaBand'),
    codingStatus: sp.get('codingStatus'),
    exclusionCode: sp.get('exclusionCode'),
    actor: sp.get('actor'),
  });
  return {
    filters: {
      ...base.filters,
      sourceDb: sp.get('sourceDb') || 'ALL',
      q: sp.get('q') || '',
    },
    recordId: base.recordId,
    focusStage,
  };
}

export function buildJourneyUrlParams(
  filters: JourneyUiFilters,
  selectedRecordId: string | null
): URLSearchParams {
  const qs = new URLSearchParams({ screen: 'journey' });
  if (filters.scope !== 'canonical') qs.set('scope', filters.scope);
  if (filters.arm !== 'ALL') qs.set('arm', filters.arm);
  if (filters.bucket !== 'ALL') qs.set('bucket', filters.bucket);
  if (filters.sourceStatus !== 'ALL') qs.set('status', filters.sourceStatus);
  if (filters.sourceDb !== 'ALL') qs.set('sourceDb', filters.sourceDb);
  if (filters.exclusionCode !== 'ALL') qs.set('exclusionCode', filters.exclusionCode);
  if (filters.actor !== 'ALL') qs.set('actor', filters.actor);
  if (filters.qaBand !== 'ALL') qs.set('qaBand', filters.qaBand);
  if (filters.codingStatus !== 'ALL') qs.set('codingStatus', filters.codingStatus);
  if (filters.q.trim()) qs.set('q', filters.q.trim());
  if (selectedRecordId) qs.set('record', selectedRecordId);
  return qs;
}

export function buildJourneySourceQueryParams(
  filters: JourneyUiFilters,
  activeProtocolId: string,
  qVal: string
): URLSearchParams {
  const qs = new URLSearchParams({
    view: 'sources',
    page: String(filters.page),
    pageSize: '50',
  });
  if (activeProtocolId) qs.set('protocolVersionId', activeProtocolId);
  const effectiveArm = filters.bucket === 'db_removed_pre' ? 'DATABASES' : filters.arm;
  if (effectiveArm !== 'ALL') qs.set('arm', effectiveArm);
  if (filters.sourceStatus !== 'ALL') qs.set('status', filters.sourceStatus);
  if (qVal) qs.set('q', qVal);
  return qs;
}

export function buildJourneyRecordsQueryParams(
  filters: JourneyUiFilters,
  activeProtocolId: string,
  qVal: string
): URLSearchParams {
  const qs = new URLSearchParams({
    view: 'records',
    page: String(filters.page),
    pageSize: '50',
    scope: filters.scope,
    arm: filters.arm,
    bucket: filters.bucket,
  });
  if (activeProtocolId) qs.set('protocolVersionId', activeProtocolId);
  if (filters.sourceDb !== 'ALL') qs.set('sourceDb', filters.sourceDb);
  if (filters.exclusionCode !== 'ALL') qs.set('exclusionCode', filters.exclusionCode);
  if (filters.actor !== 'ALL') qs.set('actor', filters.actor);
  if (filters.qaBand !== 'ALL') qs.set('qaBand', filters.qaBand);
  if (filters.codingStatus !== 'ALL') qs.set('codingStatus', filters.codingStatus);
  if (qVal) qs.set('q', qVal);
  return qs;
}
