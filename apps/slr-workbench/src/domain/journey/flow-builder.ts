import type { Prisma2020FlowMetrics } from '@/domain/reporting/types';
import type {
  JourneyArm,
  JourneyFlowGraph,
  JourneyFlowLink,
  JourneyFlowNode,
} from './types';

export interface BuildJourneyFlowInput {
  readonly arm: JourneyArm;
  readonly metrics: Prisma2020FlowMetrics;
  readonly postImportMergedCount: number;
  readonly withheldStage4Count: number;
  readonly pendingStage4Count: number;
  readonly s3AppraisedCount?: number;
  readonly codedStage4Count?: number;
}

export function buildJourneyFlowGraph(input: BuildJourneyFlowInput): JourneyFlowGraph {
  const { arm, metrics: m, postImportMergedCount, withheldStage4Count, pendingStage4Count } = input;
  const includeDb = arm === 'ALL' || arm === 'DATABASES';
  const includeOther = arm === 'ALL' || arm === 'OTHER_METHODS';

  const nodes: JourneyFlowNode[] = [];
  const links: JourneyFlowLink[] = [];

  const dbAuto = m.databaseAutomationRemoved ?? 0; // invariant-ok: optional PRISMA field
  const dbOther = m.databaseOtherRemoved ?? 0; // invariant-ok: optional PRISMA field
  const omAuto = m.otherMethodsAutomationRemoved ?? 0; // invariant-ok: optional PRISMA field
  const omOther = m.otherMethodsOtherRemoved ?? 0; // invariant-ok: optional PRISMA field

  const preAuto = (includeDb ? dbAuto : 0) + (includeOther ? omAuto : 0);
  const preOther = (includeDb ? dbOther : 0) + (includeOther ? omOther : 0);
  const dupes = (includeDb ? m.databaseDuplicatesRemoved : 0) + (includeOther ? m.otherMethodsDuplicatesRemoved : 0);
  const totalIngested = (includeDb ? m.databaseRecordsIdentified : 0) + (includeOther ? m.otherMethodsRecordsIdentified : 0);

  const dbStudies = m.databaseStudiesIncluded ?? Math.max(0, m.totalStudiesIncluded - m.otherMethodsStudiesIncluded); // invariant-ok: optional PRISMA field
  const dbReports = m.databaseReportsOfIncludedStudies ?? dbStudies; // invariant-ok: optional PRISMA field
  const omReports = m.otherMethodsReportsOfIncludedStudies ?? m.otherMethodsStudiesIncluded; // invariant-ok: optional PRISMA field

  if (includeDb) {
    nodes.push({ id: 'db_identified', column: 0, label: 'DB identified', count: m.databaseRecordsIdentified, tone: 'neutral' });
    nodes.push({ id: 'db_removed_pre', column: 1, label: 'DB removed pre-screen', count: m.databaseDuplicatesRemoved + dbAuto + dbOther, tone: 'exclude' });
    nodes.push({ id: 'db_screened', column: 2, label: 'Stage 1 T/A screened', count: m.stage1Screened, tone: 'neutral' });
    nodes.push({ id: 'db_excluded_s1', column: 3, label: 'Stage 1 excluded', count: m.stage1Excluded, tone: 'exclude' });
    nodes.push({ id: 'db_sought', column: 3, label: 'Full texts sought', count: m.fulltextReportsSought, tone: 'neutral' });
    nodes.push({ id: 'db_not_retrieved', column: 4, label: 'Not retrieved', count: m.fulltextReportsNotRetrieved, tone: 'exclude' });
    nodes.push({ id: 'db_assessed', column: 4, label: 'Stage 2 assessed', count: m.fulltextReportsAssessed, tone: 'neutral' });
    nodes.push({ id: 'db_excluded_s2', column: 5, label: 'Stage 2 excluded', count: m.fulltextReportsExcluded, tone: 'exclude' });
    nodes.push({ id: 'db_included', column: 5, label: 'Included (DB reports)', count: dbReports, tone: 'include' });

    links.push({ id: 'lk-db-pre', from: 'db_identified', to: 'db_removed_pre', count: m.databaseDuplicatesRemoved + dbAuto + dbOther, tone: 'exclude' });
    links.push({ id: 'lk-db-s1', from: 'db_identified', to: 'db_screened', count: m.stage1Screened, tone: 'neutral' });
    links.push({ id: 'lk-s1-ex', from: 'db_screened', to: 'db_excluded_s1', count: m.stage1Excluded, tone: 'exclude' });
    links.push({ id: 'lk-s1-ret', from: 'db_screened', to: 'db_sought', count: m.fulltextReportsSought, tone: 'neutral' });
    links.push({ id: 'lk-ret-nr', from: 'db_sought', to: 'db_not_retrieved', count: m.fulltextReportsNotRetrieved, tone: 'exclude' });
    links.push({ id: 'lk-ret-s2', from: 'db_sought', to: 'db_assessed', count: m.fulltextReportsAssessed, tone: 'neutral' });
    links.push({ id: 'lk-s2-ex', from: 'db_assessed', to: 'db_excluded_s2', count: m.fulltextReportsExcluded, tone: 'exclude' });
    links.push({ id: 'lk-s2-inc', from: 'db_assessed', to: 'db_included', count: dbReports, tone: 'include' });
  }

  if (includeOther) {
    nodes.push({ id: 'other_identified', column: 0, label: 'Other methods identified', count: m.otherMethodsRecordsIdentified, tone: 'neutral' });
    nodes.push({ id: 'other_sought', column: 3, label: 'Other sought', count: m.otherMethodsReportsSought, tone: 'neutral' });
    nodes.push({ id: 'other_assessed', column: 4, label: 'Other Stage 2 assessed', count: m.otherMethodsReportsAssessed, tone: 'neutral' });
    nodes.push({ id: 'other_included', column: 5, label: 'Included (Other reports)', count: omReports, tone: 'include' });

    links.push({ id: 'lk-om-ret', from: 'other_identified', to: 'other_sought', count: m.otherMethodsReportsSought, tone: 'neutral' });
    links.push({ id: 'lk-om-s2', from: 'other_sought', to: 'other_assessed', count: m.otherMethodsReportsAssessed, tone: 'neutral' });
    links.push({ id: 'lk-om-inc', from: 'other_assessed', to: 'other_included', count: omReports, tone: 'include' });
  }

  const totalStudies = arm === 'DATABASES'
    ? dbStudies
    : arm === 'OTHER_METHODS'
      ? m.otherMethodsStudiesIncluded
      : m.totalStudiesIncluded;
  const codedCount = input.codedStage4Count ?? m.studiesCodedInStage4;
  const s3Assessed = input.s3AppraisedCount ?? (m.qaBandCounts.high + m.qaBandCounts.moderate + m.qaBandCounts.low);

  nodes.push({ id: 'total_included', column: 6, label: 'Total included studies', count: totalStudies, tone: 'include' });
  nodes.push({ id: 's3_appraised', column: 7, label: 'Stage 3 QA appraised', count: s3Assessed, tone: 'neutral' });
  nodes.push({ id: 's4_coded', column: 8, label: 'Stage 4 coded', count: codedCount, tone: 'include' });
  if (withheldStage4Count > 0) {
    nodes.push({ id: 's4_withheld', column: 8, label: 'Withheld (D38)', count: withheldStage4Count, tone: 'review' });
  }
  if (pendingStage4Count > 0) {
    nodes.push({ id: 's4_pending', column: 8, label: 'Pending Stage 4', count: pendingStage4Count, tone: 'review' });
  }

  if (includeDb) {
    links.push({ id: 'lk-db-tot', from: 'db_included', to: 'total_included', count: dbStudies, tone: 'include' });
  }
  if (includeOther) {
    links.push({ id: 'lk-om-tot', from: 'other_included', to: 'total_included', count: m.otherMethodsStudiesIncluded, tone: 'include' });
  }
  const s4Source = s3Assessed > 0 ? 's3_appraised' : 'total_included';
  links.push({ id: 'lk-tot-s3', from: 'total_included', to: 's3_appraised', count: s3Assessed, tone: 'neutral' });
  links.push({ id: 'lk-s3-s4', from: s4Source, to: 's4_coded', count: codedCount, tone: 'include' });
  if (withheldStage4Count > 0) {
    links.push({ id: 'lk-s3-s4-withheld', from: s4Source, to: 's4_withheld', count: withheldStage4Count, tone: 'review' });
  }
  if (pendingStage4Count > 0) {
    links.push({ id: 'lk-s3-s4-pending', from: s4Source, to: 's4_pending', count: pendingStage4Count, tone: 'review' });
  }

  return {
    arm,
    totalIngested,
    preImportAutomationRemoved: preAuto,
    preImportOtherRemoved: preOther,
    importDuplicatesRemoved: dupes,
    postImportMergedCount,
    reconciliationStatus: m.reconciliation.status,
    prismaMetrics: m,
    nodes,
    links,
  };
}
