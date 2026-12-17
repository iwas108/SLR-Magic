import React from 'react';
import { DuplicatesScreen } from '@/ui/screens/DuplicatesScreen';
import { FullTextsScreen } from '@/ui/screens/FullTextsScreen';
import { ProjectsScreen } from '@/ui/screens/ProjectsScreen';
import { ProtocolScreen } from '@/ui/screens/ProtocolScreen';
import { RecordsScreen } from '@/ui/screens/RecordsScreen';
import { ReviewScreen } from '@/ui/screens/ReviewScreen';
import { RunsScreen } from '@/ui/screens/RunsScreen';
import { SearchesScreen } from '@/ui/screens/SearchesScreen';
import { ValidationScreen } from '@/ui/screens/ValidationScreen';
import { CodingScreen } from '@/ui/screens/CodingScreen';
import { SnowballScreen } from '@/ui/screens/SnowballScreen';
import { ReportsScreen } from '@/ui/screens/ReportsScreen';
import { RecordJourneyScreen } from '@/ui/screens/RecordJourneyScreen';
import { TwinAnatomyScreen } from '@/ui/screens/TwinAnatomyScreen';
import { ModelsScreen } from '@/ui/screens/ModelsScreen';
import { PromptLabScreen } from '@/ui/screens/PromptLabScreen';
import { ConsistencyQcScreen } from '@/ui/screens/ConsistencyQcScreen';

export default async function HomePage(props: {
  readonly searchParams: Promise<{
    readonly screen?: string;
    readonly stage?: string;
    readonly filter?: string;
    readonly subFilter?: string;
    readonly newRunStage?: string;
    readonly view?: string;
    readonly record?: string;
    readonly recordId?: string;
    readonly bucket?: string;
    readonly scope?: string;
    readonly arm?: string;
    readonly run?: string;
    readonly call?: string;
    readonly qaBand?: string;
    readonly codingStatus?: string;
    readonly exclusionCode?: string;
    readonly actor?: string;
    readonly focus?: string;
    readonly page?: string;
    readonly quote?: string;
  }>;
}): Promise<React.ReactElement> {
  const {
    screen, stage, filter, subFilter, newRunStage, view, record, recordId,
    bucket, scope, arm, run, call, qaBand, codingStatus, exclusionCode, actor, focus, page, quote,
  } = await props.searchParams;
  if (screen === 'protocol') {
    return <ProtocolScreen />;
  }
  if (screen === 'models') {
    return <ModelsScreen />;
  }
  if (screen === 'prompt-lab') {
    return <PromptLabScreen />;
  }
  if (screen === 'searches') {
    return <SearchesScreen />;
  }
  if (screen === 'duplicates') {
    return <DuplicatesScreen />;
  }
  if (screen === 'records') {
    return <RecordsScreen />;
  }
  if (screen === 'fulltexts') {
    return <FullTextsScreen initialView={view} initialRecordId={record} />;
  }
  if (screen === 'runs') {
    return (
      <RunsScreen
        initialNewRunStage={newRunStage}
        initialView={view}
        initialRunId={run}
        initialCallId={call}
      />
    );
  }
  if (screen === 'review') {
    return <ReviewScreen initialStage={stage} initialFilter={filter} initialSubFilter={subFilter} />;
  }
  if (screen === 'validation') {
    return <ValidationScreen />;
  }
  if (screen === 'consistency') {
    return <ConsistencyQcScreen />;
  }
  if (screen === 'coding') {
    const parsedPage = page ? Number.parseInt(page, 10) : NaN;
    return (
      <CodingScreen
        initialPage={Number.isInteger(parsedPage) && parsedPage > 0 ? parsedPage : undefined}
        initialQuote={quote}
      />
    );
  }
  if (screen === 'snowballing') {
    return <SnowballScreen />;
  }
  if (screen === 'reports') {
    return <ReportsScreen />;
  }
  if (screen === 'journey') {
    return (
      <RecordJourneyScreen
        initialBucket={bucket}
        initialScope={scope}
        initialArm={arm}
        initialRecordId={recordId ?? record}
        initialQaBand={qaBand}
        initialCodingStatus={codingStatus}
        initialExclusionCode={exclusionCode}
        initialActor={actor}
        initialFocus={focus}
      />
    );
  }
  if (screen === 'anatomy') {
    return <TwinAnatomyScreen initialRecordId={recordId ?? record} />;
  }
  return <ProjectsScreen />;
}
