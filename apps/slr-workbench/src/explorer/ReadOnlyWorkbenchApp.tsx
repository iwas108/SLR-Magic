'use client';

import React, { useEffect, useState } from 'react';
import {
  getWorkbenchSearchParams,
  READONLY_ALLOWED_SCREENS,
  WorkbenchModeProvider,
  workbenchNavigate,
  type ReadOnlyAllowedScreen,
} from '@/ui/lib/workbench-mode';
import { CodingScreen } from '@/ui/screens/CodingScreen';
import { ProtocolScreen } from '@/ui/screens/ProtocolScreen';
import { RecordJourneyScreen } from '@/ui/screens/RecordJourneyScreen';
import { RecordsScreen } from '@/ui/screens/RecordsScreen';
import { ReportsScreen } from '@/ui/screens/ReportsScreen';
import { ReviewScreen } from '@/ui/screens/ReviewScreen';
import { TwinAnatomyScreen } from '@/ui/screens/TwinAnatomyScreen';
import type { WorkbenchArchiveDb } from '@/domain/reporting/workbench-archive-types';
import { ingestEmbeddedPdfEntries, initLocalPdfCatalog } from '@/ui/lib/local-pdf-store';
import { installVirtualApiRouter, setVirtualApiDb } from './virtual-api/router';

export interface ReadOnlyWorkbenchRoute {
  readonly screen: ReadOnlyAllowedScreen;
  readonly stage?: string;
  readonly filter?: string;
  readonly subFilter?: string;
  readonly record?: string;
  readonly bucket?: string;
  readonly scope?: string;
  readonly arm?: string;
  readonly qaBand?: string;
  readonly codingStatus?: string;
  readonly exclusionCode?: string;
  readonly actor?: string;
  readonly focus?: string;
  readonly view?: string;
  readonly page?: number;
  readonly quote?: string;
}

export function parseReadOnlyRoute(): ReadOnlyWorkbenchRoute {
  const sp = getWorkbenchSearchParams();
  const rawScreen = (sp.get('screen') ?? 'reports').toLowerCase();
  const screen: ReadOnlyAllowedScreen = (READONLY_ALLOWED_SCREENS as readonly string[]).includes(
    rawScreen,
  )
    ? (rawScreen as ReadOnlyAllowedScreen)
    : 'reports';
  const rawPage = Number(sp.get('page'));
  return {
    screen,
    stage: sp.get('stage') ?? undefined,
    filter: sp.get('filter') ?? undefined,
    subFilter: sp.get('subFilter') ?? undefined,
    record: sp.get('record') ?? sp.get('recordId') ?? undefined,
    bucket: sp.get('bucket') ?? undefined,
    scope: sp.get('scope') ?? undefined,
    arm: sp.get('arm') ?? undefined,
    qaBand: sp.get('qaBand') ?? undefined,
    codingStatus: sp.get('codingStatus') ?? undefined,
    exclusionCode: sp.get('exclusionCode') ?? undefined,
    actor: sp.get('actor') ?? undefined,
    focus: sp.get('focus') ?? undefined,
    view: sp.get('view') ?? undefined,
    page: Number.isFinite(rawPage) && rawPage > 0 ? Math.floor(rawPage) : undefined,
    quote: sp.get('quote') ?? undefined,
  };
}

export interface ReadOnlyWorkbenchAppProps {
  readonly db: WorkbenchArchiveDb;
  readonly brandLabel?: string;
  readonly embeddedPdfs?: ReadonlyArray<{
    readonly recordId: string;
    readonly fileName: string;
    readonly sha256: string;
    readonly bytes: Uint8Array;
  }>;
  readonly onSwitchSnapshot?: () => void;
  readonly onExportSnapshot?: () => void;
}

export function ReadOnlyWorkbenchApp({
  db,
  brandLabel,
  embeddedPdfs = [],
  onSwitchSnapshot,
  onExportSnapshot,
}: ReadOnlyWorkbenchAppProps): React.ReactElement {
  (globalThis as { __SLR_READONLY_MODE__?: boolean }).__SLR_READONLY_MODE__ = true;
  installVirtualApiRouter(db);
  setVirtualApiDb(db);

  const [route, setRoute] = useState<ReadOnlyWorkbenchRoute>(parseReadOnlyRoute);

  useEffect(() => {
    setVirtualApiDb(db);
    initLocalPdfCatalog(db.journey.records, db.journey.detailsByRecordId);
    if (embeddedPdfs.length > 0) {
      ingestEmbeddedPdfEntries(embeddedPdfs);
    }
  }, [db, embeddedPdfs]);

  useEffect(() => {
    const sync = () => {
      const next = parseReadOnlyRoute();
      setRoute((prev) =>
        prev.screen === next.screen &&
        prev.stage === next.stage &&
        prev.filter === next.filter &&
        prev.subFilter === next.subFilter &&
        prev.record === next.record &&
        prev.bucket === next.bucket &&
        prev.scope === next.scope &&
        prev.arm === next.arm &&
        prev.qaBand === next.qaBand &&
        prev.codingStatus === next.codingStatus &&
        prev.exclusionCode === next.exclusionCode &&
        prev.actor === next.actor &&
        prev.focus === next.focus &&
        prev.view === next.view &&
        prev.page === next.page &&
        prev.quote === next.quote
          ? prev
          : next,
      );
    };
    window.addEventListener('hashchange', sync);
    window.addEventListener('slr:workbench-navigate', sync);
    return () => {
      window.removeEventListener('hashchange', sync);
      window.removeEventListener('slr:workbench-navigate', sync);
    };
  }, []);

  let screenEl: React.ReactElement;
  switch (route.screen) {
    case 'journey':
      screenEl = (
        <RecordJourneyScreen
          initialBucket={route.bucket}
          initialScope={route.scope}
          initialArm={route.arm}
          initialRecordId={route.record}
          initialQaBand={route.qaBand}
          initialCodingStatus={route.codingStatus}
          initialExclusionCode={route.exclusionCode}
          initialActor={route.actor}
          initialFocus={route.focus}
        />
      );
      break;
    case 'anatomy':
      screenEl = <TwinAnatomyScreen initialRecordId={route.record} />;
      break;
    case 'protocol':
      screenEl = <ProtocolScreen />;
      break;
    case 'records':
      screenEl = <RecordsScreen />;
      break;
    case 'review':
      screenEl = (
        <ReviewScreen
          initialStage={route.stage}
          initialFilter={route.filter}
          initialSubFilter={route.subFilter}
          initialView={route.view}
          initialPage={route.page}
          initialQuote={route.quote}
        />
      );
      break;
    case 'coding':
      screenEl = <CodingScreen initialPage={route.page} initialQuote={route.quote} />;
      break;
    case 'reports':
    default:
      screenEl = <ReportsScreen />;
      break;
  }

  return (
    <WorkbenchModeProvider
      mode="readonly"
      hasEmbeddedPdfs={embeddedPdfs.length > 0}
      archiveMeta={db.meta}
      activeScreen={route.screen}
      brandLabel={brandLabel}
      onSwitchSnapshot={onSwitchSnapshot}
      onExportSnapshot={onExportSnapshot}
      navigate={workbenchNavigate}
    >
      {screenEl}
    </WorkbenchModeProvider>
  );
}
