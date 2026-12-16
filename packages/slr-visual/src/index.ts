export const VISUAL_PACKAGE_VERSION = '2.0.0';

export interface CodebookMetricDatum {
  fieldKey: string;
  token: string;
  uniquePaperCount: number;
  uniquePaperPrevalencePct: number;
  tagShareCount: number;
  tagSharePct: number;
}

export interface ProvenanceBreakdown {
  total: number;
  humanVerified: number;
  humanSupervisedUnanimous: number;
  pending: number;
}

export {
  allocateHareHamiltonPercentages,
  extractFieldTokens,
  aggregateCodebookFieldMetrics,
  buildCooccurrenceMatrix,
  extractNumericDistribution,
  aggregateYearTrend,
  aggregateVenueDistribution,
  aggregateProvenanceBreakdown,
  type ProvenanceCounts,
  type CodebookTagMetric,
  type CodebookFieldMetricSummary,
  type CooccurrenceMatrix,
  type NumericDistributionSummary,
  type YearTrendPoint,
  type VenueDistributionItem,
} from './metrics/codebook-metrics.js';

export {
  STUDIO_CHART_CATALOG,
  type StudioChartId,
  type StudioChartDescriptor,
} from './charts/echarts-studio-catalog.js';

export {
  buildStudioChartOption,
  type StudioChartContext,
} from './charts/echarts-studio-19.js';

export {
  validatePrisma2020,
  renderPrisma2020Svg,
  type Prisma2020Counts,
  type Prisma2020ValidationResult,
} from './prisma/prisma-2020.js';

export {
  VizTemplateLayoutSchema,
  VizTemplateSpecSchema,
  compileTemplate3dScene,
  renderTemplate2dFallbackSvg,
  type VizTemplateSpec,
  type Scene3DNode,
  type Compiled3DScene,
} from './scene3d/template-scene-builder.js';
