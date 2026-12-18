import { describe, expect, it } from 'vitest';
import type { CodebookField, PortablePaperRecordV2 } from '@slr-magic/contracts';
import {
  STUDIO_CHART_CATALOG,
  aggregateCodebookFieldMetrics,
  allocateHareHamiltonPercentages,
  buildCooccurrenceMatrix,
  buildStudioChartOption,
  compileTemplate3dScene,
  extractNumericDistribution,
  renderPrisma2020Svg,
  renderTemplate2dFallbackSvg,
  validatePrisma2020,
} from '../index.js';

const FIELDS: CodebookField[] = [
  {
    key: 'hardware',
    label: 'Hardware Target',
    description: 'MCU or Edge hardware target',
    type: 'multi_enum',
    required: true,
    enumValues: ['ESP32', 'STM32', 'RaspberryPi'],
    requireQuoteGrounding: true,
  },
  {
    key: 'algorithm',
    label: 'Model Family',
    description: 'ML algorithm used',
    type: 'enum',
    required: true,
    enumValues: ['DecisionTree', 'TinyCNN', 'RandomForest'],
    requireQuoteGrounding: false,
  },
  {
    key: 'ram_kb',
    label: 'Peak RAM',
    description: 'Memory footprint in KB',
    type: 'number_with_unit',
    required: false,
    unit: 'KB',
    requireQuoteGrounding: false,
  },
];

const RECORDS: PortablePaperRecordV2[] = [
  {
    id: 'p1',
    canonicalDoi: '10.1000/p1',
    title: 'Edge DT on ESP32',
    authors: ['Alice', 'Bob'],
    year: 2023,
    venue: 'IEEE IoT',
    provenanceBadge: 'HUMAN_VERIFIED',
    finalDecision: 'INCLUDE',
    finalStage: 4,
    extracted: { hardware: ['ESP32', 'STM32'], algorithm: 'DecisionTree', ram_kb: 120 },
    quality: { rigor: 4, clarity: 5 },
  },
  {
    id: 'p2',
    canonicalDoi: '10.1000/p2',
    title: 'TinyCNN for MCU',
    authors: ['Alice', 'Carol'],
    year: 2024,
    venue: 'ACM SenSys',
    provenanceBadge: 'HUMAN_SUPERVISED_UNANIMOUS',
    finalDecision: 'INCLUDE',
    finalStage: 4,
    extracted: { hardware: ['ESP32'], algorithm: 'TinyCNN', ram_kb: 240 },
    quality: { rigor: 5, clarity: 4 },
  },
  {
    id: 'p3',
    canonicalDoi: null,
    title: 'Random Forest on Pi',
    authors: ['Dave'],
    year: 2024,
    venue: 'IEEE IoT',
    provenanceBadge: 'PENDING',
    finalDecision: 'EXCLUDE',
    finalStage: 1,
    extracted: { hardware: ['RaspberryPi'], algorithm: 'RandomForest', ram_kb: 512 },
    quality: { rigor: 3, clarity: 4 },
  },
];

describe('WP-018: Dynamic Codebook Metrics & 19-Chart Studio', () => {
  it('allocates Hare-Hamilton percentages summing exactly to 100.0', () => {
    const pcts = allocateHareHamiltonPercentages([1, 1, 1], 1);
    const sum = pcts.reduce((a, b) => a + b, 0);
    expect(Number(sum.toFixed(1))).toBe(100);
    expect(allocateHareHamiltonPercentages([0, 0])).toEqual([0, 0]);
  });

  it('distinguishes Unique Paper Prevalence from Hare-Hamilton Tag Share', () => {
    const summary = aggregateCodebookFieldMetrics(RECORDS, FIELDS[0]!);
    expect(summary.totalRecords).toBe(3);
    expect(summary.totalTagMentions).toBe(4);
    const esp32 = summary.metrics.find((m) => m.token === 'ESP32');
    expect(esp32).toBeDefined();
    expect(esp32?.uniquePaperCount).toBe(2);
    expect(esp32?.uniquePaperPrevalencePct).toBe(66.7);
    expect(esp32?.tagSharePct).toBe(50);

    const shareSum = summary.metrics.reduce((acc, m) => acc + m.tagSharePct, 0);
    expect(Number(shareSum.toFixed(1))).toBe(100);
  });

  it('builds co-occurrence matrix and numeric distribution', () => {
    const cooc = buildCooccurrenceMatrix(RECORDS, FIELDS[0]!, FIELDS[1]!);
    expect(cooc.rows).toEqual(['ESP32', 'RaspberryPi', 'STM32']);
    expect(cooc.cols).toEqual(['DecisionTree', 'RandomForest', 'TinyCNN']);
    const dist = extractNumericDistribution(RECORDS, FIELDS[2]!);
    expect(dist.min).toBe(120);
    expect(dist.median).toBe(240);
    expect(dist.max).toBe(512);
  });

  it('builds valid ECharts options for all 19 studio charts', () => {
    expect(STUDIO_CHART_CATALOG).toHaveLength(19);
    for (const desc of STUDIO_CHART_CATALOG) {
      const opt = buildStudioChartOption(desc.id, {
        records: RECORDS,
        fields: FIELDS,
        primaryFieldKey: 'hardware',
        secondaryFieldKey: 'algorithm',
        numericFieldKey: 'ram_kb',
        consistencyRuns: [
          {
            id: 'run-1',
            projectId: 'proj-1',
            protocolVersionId: 'proto-1',
            stage: 1,
            runGroupId: 'grp-1',
            modelProfileIds: ['m1', 'm2'],
            fleissKappa: 0.82,
            krippendorffAlpha: 0.81,
            percentAgreement: 0.9,
            quoteGroundingRate: 0.95,
            createdAt: '2026-01-01T00:00:00.000Z',
          },
        ],
      });
      expect(opt).toBeTypeOf('object');
      expect(Array.isArray(opt.series)).toBe(true);
    }
  });
});

describe('WP-019: PRISMA 2020 Validator/SVG & 3D Template Scene Compiler', () => {
  it('validates all 13 PRISMA 2020 invariants and renders SVG', () => {
    const validCounts = {
      identifiedDatabases: 100,
      identifiedRegisters: 20,
      identifiedOtherMethods: 5,
      duplicatesRemoved: 15,
      automationIneligible: 5,
      otherRemovedBeforeScreening: 0,
      recordsScreened: 100,
      recordsExcludedTitleAbstract: 70,
      reportsSoughtForRetrieval: 30,
      reportsNotRetrieved: 5,
      reportsAssessedForEligibility: 25,
      reportsExcludedWithReasons: { 'Wrong outcome': 10, 'No MCU metric': 3 },
      studiesIncludedInReview: 14,
      snowballingAdded: 2,
    };

    const res = validatePrisma2020(validCounts);
    expect(res.invariantCount).toBe(13);
    expect(res.valid).toBe(true);
    expect(res.violations).toEqual([]);

    const svg = renderPrisma2020Svg(validCounts, { strict: true });
    expect(svg).toContain('<svg');
    expect(svg).toContain('13/13 PASS');
    expect(svg).toContain('Wrong outcome: n = 10');

    const bad = validatePrisma2020({ ...validCounts, studiesIncludedInReview: 99 });
    expect(bad.valid).toBe(false);
    expect(bad.violations.some((v) => v.includes('INV-13'))).toBe(true);
    expect(() => renderPrisma2020Svg({ ...validCounts, studiesIncludedInReview: 99 }, { strict: true })).toThrow();
  });

  it('compiles template-driven 3D scene and 2D SVG fallback', () => {
    const scene = compileTemplate3dScene(
      {
        templateId: 'tpl-1',
        title: 'Hardware Landscape',
        primaryAxisFieldKey: 'hardware',
        layout: 'cluster_spheres',
        palette: ['#2563eb', '#16a34a'],
      },
      RECORDS,
      FIELDS,
    );
    expect(scene.nodes.length).toBe(3);
    expect(scene.axes.xLabel).toBe('Hardware Target');
    const svg = renderTemplate2dFallbackSvg(scene);
    expect(svg).toContain('<svg');
    expect(svg).toContain('2D Projection Fallback');
  });

  it('handles NR exclusion, unit-suffixed numerics, bubble gap map, Sturges histogram, and secondary/color/size 3D axes', () => {
    const unitFields: CodebookField[] = [
      ...FIELDS,
      {
        key: 'flag',
        label: 'Deployed',
        description: 'Boolean flag',
        type: 'boolean',
        required: false,
        requireQuoteGrounding: false,
      },
    ];
    const unitRecords: PortablePaperRecordV2[] = [
      ...RECORDS,
      {
        id: 'p4',
        canonicalDoi: null,
        title: 'Unit Suffix & NR',
        authors: ['Eve'],
        year: 2025,
        venue: 'Sensors',
        provenanceBadge: 'HUMAN_VERIFIED',
        finalDecision: 'INCLUDE',
        finalStage: 4,
        extracted: { hardware: 'NR', algorithm: 'DecisionTree', ram_kb: '12.5 ms', flag: false },
        quality: {},
        verifiedQuotes: [{ fieldKey: 'algorithm', pageNumber: 2, quoteText: 'DecisionTree', verified: true }],
      },
    ];
    const summary = aggregateCodebookFieldMetrics(unitRecords, unitFields[0]!);
    expect(summary.metrics.some((m) => m.token === 'NR')).toBe(false);
    const flagSummary = aggregateCodebookFieldMetrics(unitRecords, unitFields[3]!);
    expect(flagSummary.metrics.some((m) => m.token === 'No')).toBe(true);
    const dist = extractNumericDistribution(unitRecords, unitFields[2]!);
    expect(dist.min).toBe(12.5);

    const bubbleOpt = buildStudioChartOption('cross_field_cooccurrence', {
      records: unitRecords,
      fields: unitFields,
      primaryFieldKey: 'hardware',
      secondaryFieldKey: 'algorithm',
      chart7Mode: 'bubble',
    });
    expect((bubbleOpt.series as Array<{ type: string }>)[0]?.type).toBe('scatter');

    const histOpt = buildStudioChartOption('numeric_histogram', {
      records: unitRecords,
      fields: unitFields,
      numericFieldKey: 'ram_kb',
    });
    expect(((histOpt.xAxis as { data: string[] }).data)[0]).toContain('–');

    const scene2d = compileTemplate3dScene(
      {
        templateId: 'tpl-2',
        title: 'Co-occurrence 3D',
        primaryAxisFieldKey: 'hardware',
        secondaryAxisFieldKey: 'algorithm',
        colorFieldKey: 'algorithm',
        sizeFieldKey: 'ram_kb',
        layout: 'grid_pillars',
        palette: ['#2563eb', '#16a34a'],
      },
      unitRecords,
      unitFields,
    );
    expect(scene2d.axes.zLabel).toBe('Model Family');
    expect(scene2d.nodes.some((n) => n.label.includes('×'))).toBe(true);
  });
});
