import type { CodebookField } from '@slr-magic/contracts';

export interface ProvenanceCounts {
  humanVerified: number;
  humanSupervisedUnanimous: number;
  pending: number;
}

export interface CodebookTagMetric {
  token: string;
  uniquePaperCount: number;
  uniquePaperPrevalencePct: number;
  tagShareCount: number;
  tagSharePct: number;
  provenance: ProvenanceCounts;
}

export interface CodebookFieldMetricSummary {
  fieldKey: string;
  fieldLabel: string;
  fieldType: CodebookField['type'];
  totalRecords: number;
  populatedRecords: number;
  totalTagMentions: number;
  metrics: CodebookTagMetric[];
}

export interface CooccurrenceMatrix {
  rows: string[];
  cols: string[];
  matrix: number[][];
}

export interface NumericDistributionSummary {
  fieldKey: string;
  unit?: string;
  values: number[];
  min: number;
  max: number;
  median: number;
  mean: number;
}

export interface YearTrendPoint extends ProvenanceCounts {
  year: number;
  total: number;
}

export interface VenueDistributionItem {
  venue: string;
  count: number;
  pct: number;
}
