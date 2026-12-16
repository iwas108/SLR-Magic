export type StudioChartId =
  | 'year_trend'
  | 'provenance_donut'
  | 'venue_bar'
  | 'decision_stage_funnel'
  | 'prisma_sankey_flow'
  | 'field_prevalence_bar'
  | 'field_hare_hamilton_share'
  | 'field_prevalence_vs_share'
  | 'field_provenance_stacked'
  | 'field_temporal_heatmap'
  | 'cross_field_cooccurrence'
  | 'numeric_histogram'
  | 'numeric_by_year_scatter'
  | 'quality_score_radar'
  | 'completeness_gauge'
  | 'consistency_kappa_bar'
  | 'exclusion_reason_pareto'
  | 'author_productivity_bar'
  | 'evidence_grounding_coverage';

export interface StudioChartDescriptor {
  id: StudioChartId;
  index: number;
  title: string;
  category: 'bibliometrics' | 'prisma' | 'codebook' | 'provenance' | 'quality';
  description: string;
  requiresNumericField?: boolean;
  requiresTwoFields?: boolean;
}

export const STUDIO_CHART_CATALOG: StudioChartDescriptor[] = [
  {
    id: 'year_trend',
    index: 1,
    title: 'Publication Year & Provenance Trend',
    category: 'bibliometrics',
    description: 'Annual cohort volume stacked by HITL provenance authority.',
  },
  {
    id: 'provenance_donut',
    index: 2,
    title: 'HITL Provenance Authority Breakdown',
    category: 'provenance',
    description: 'Share of HUMAN_VERIFIED, HUMAN_SUPERVISED_UNANIMOUS, and PENDING records.',
  },
  {
    id: 'venue_bar',
    index: 3,
    title: 'Top Publication Venues',
    category: 'bibliometrics',
    description: 'Distribution of included/screened papers across venues.',
  },
  {
    id: 'decision_stage_funnel',
    index: 4,
    title: 'Screening & Final Decision Funnel',
    category: 'prisma',
    description: 'Record progression from identification to final inclusion.',
  },
  {
    id: 'prisma_sankey_flow',
    index: 5,
    title: 'PRISMA Record Flow Breakdown',
    category: 'prisma',
    description: 'Stage-level counts for identified, screened, full-text, and included records.',
  },
  {
    id: 'field_prevalence_bar',
    index: 6,
    title: 'Unique Paper Prevalence by Codebook Tag',
    category: 'codebook',
    description: 'Percentage of unique papers mentioning each codebook tag.',
  },
  {
    id: 'field_hare_hamilton_share',
    index: 7,
    title: 'Hare-Hamilton Tag Share Distribution',
    category: 'codebook',
    description: 'Largest-remainder normalized share summing to 100.0% across all tag mentions.',
  },
  {
    id: 'field_prevalence_vs_share',
    index: 8,
    title: 'Prevalence vs. Tag Share Comparison',
    category: 'codebook',
    description: 'Side-by-side comparison of Unique Paper Prevalence and Hare-Hamilton Tag Share.',
  },
  {
    id: 'field_provenance_stacked',
    index: 9,
    title: 'Codebook Tag Provenance Stacked Bar',
    category: 'provenance',
    description: 'Per-tag paper counts split by human verification vs. supervised unanimous sign-off.',
  },
  {
    id: 'field_temporal_heatmap',
    index: 10,
    title: 'Codebook Tag × Year Heatmap',
    category: 'codebook',
    description: 'Temporal evolution of codebook tags across publication years.',
  },
  {
    id: 'cross_field_cooccurrence',
    index: 11,
    title: 'Cross-Field Tag Co-occurrence Heatmap',
    category: 'codebook',
    description: 'Joint occurrence count matrix between two selected codebook fields.',
    requiresTwoFields: true,
  },
  {
    id: 'numeric_histogram',
    index: 12,
    title: 'Numeric Codebook Field Distribution',
    category: 'codebook',
    description: 'Binned histogram for a number_with_unit codebook field.',
    requiresNumericField: true,
  },
  {
    id: 'numeric_by_year_scatter',
    index: 13,
    title: 'Numeric Value vs. Publication Year',
    category: 'codebook',
    description: 'Scatter plot of extracted numeric values over publication year.',
    requiresNumericField: true,
  },
  {
    id: 'quality_score_radar',
    index: 14,
    title: 'Quality Appraisal Profile',
    category: 'quality',
    description: 'Mean quality appraisal dimensions across the cohort.',
  },
  {
    id: 'completeness_gauge',
    index: 15,
    title: 'Codebook Field Completeness',
    category: 'quality',
    description: 'Percentage of cohort records with populated values per required field.',
  },
  {
    id: 'consistency_kappa_bar',
    index: 16,
    title: 'Inter-Model / Inter-Rater Agreement',
    category: 'provenance',
    description: 'Agreement and Cohen kappa scores from Track A / Track B consistency runs.',
  },
  {
    id: 'exclusion_reason_pareto',
    index: 17,
    title: 'Final Decision & Stage Distribution',
    category: 'prisma',
    description: 'Breakdown of INCLUDE, EXCLUDE, and MAYBE outcomes.',
  },
  {
    id: 'author_productivity_bar',
    index: 18,
    title: 'Top Contributing Authors',
    category: 'bibliometrics',
    description: 'Most frequent authors appearing in the reviewed cohort.',
  },
  {
    id: 'evidence_grounding_coverage',
    index: 19,
    title: 'Codebook Field Population Coverage',
    category: 'quality',
    description: 'Population rate across every field in the active CodebookDefinition.',
  },
];
