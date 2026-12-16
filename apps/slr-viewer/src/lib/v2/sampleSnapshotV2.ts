import { SlrViewerSnapshotV2Schema, type SlrViewerSnapshotV2 } from '@slr-magic/contracts';

/**
 * Deterministic, fully synthetic SLR-Magic v2.0 snapshot used to explore the
 * workspace offline. Titles, authors, DOIs and numbers are fabricated and carry
 * no scientific meaning.
 */

const DESIGNS = ['Experimental', 'Quasi-experimental', 'Observational', 'Simulation', 'Case study'];
const DOMAINS = ['Agriculture', 'Urban sensing', 'Water quality', 'Air quality', 'Energy grids'];
const METHODS = ['Edge inference', 'Federated learning', 'Sensor fusion', 'Anomaly detection', 'Time-series forecasting'];
const VENUES = [
  'Journal of Synthetic Sensing',
  'Proc. Example Conf. on Edge Systems',
  'Transactions on Illustrative Analytics',
  'Workshop on Offline Methods',
  'Open Review Letters',
  'Annals of Placeholder Science',
];
const SURNAMES = ['Alder', 'Brook', 'Castell', 'Dunmore', 'Ellery', 'Fairchild', 'Garrow', 'Hale', 'Ingram', 'Jessop'];
const LIMITATIONS = [
  'Evaluation limited to a single site.',
  'No external validation cohort reported.',
  'Sensor drift was not controlled.',
  'Small sample relative to deployment scale.',
];

function lcg(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function buildRecords(): SlrViewerSnapshotV2['records'] {
  const rand = lcg(20240601);
  const pick = <T,>(arr: T[]): T => arr[Math.floor(rand() * arr.length)] as T;
  const pickMany = (arr: string[], max: number): string[] => {
    const n = 1 + Math.floor(rand() * max);
    const out = new Set<string>();
    while (out.size < n) out.add(pick(arr));
    return Array.from(out);
  };

  return Array.from({ length: 36 }, (_, i) => {
    const idx = i + 1;
    const badge = i % 6 === 5 ? 'PENDING' : i % 2 === 0 ? 'HUMAN_VERIFIED' : 'HUMAN_SUPERVISED_UNANIMOUS';
    const domains = pickMany(DOMAINS, 3);
    const methods = pickMany(METHODS, 2);
    const design = pick(DESIGNS);
    const year = 2018 + Math.floor(rand() * 7);
    const authors = [0, 1, 2].slice(0, 1 + Math.floor(rand() * 3)).map(() => `${pick(SURNAMES)}, ${String.fromCharCode(65 + Math.floor(rand() * 26))}.`);
    const limitationQuote =
      idx === 1
        ? 'Evaluation limited to a single site with 120 deployed edge sensor nodes.'
        : pick(LIMITATIONS);
    const limitationPage = idx === 1 ? 1 : 3 + Math.floor(rand() * 8);
    return {
      id: `paper-${String(idx).padStart(3, '0')}`,
      canonicalDoi: idx % 9 === 0 ? null : `10.5555/slr-sample.${String(idx).padStart(3, '0')}`,
      title: `${methods[0]} for ${domains[0].toLowerCase()}: a ${design.toLowerCase()} study (synthetic #${idx})`,
      authors: Array.from(new Set(authors)),
      year,
      venue: pick(VENUES),
      provenanceBadge: badge,
      finalDecision: 'INCLUDE',
      finalStage: badge === 'PENDING' ? 3 : 4,
      rationale: `Meets IC1 and IC2 criteria; empirical ${design.toLowerCase()} study on ${domains[0].toLowerCase()}.`,
      extracted: {
        study_design: design,
        application_domains: domains,
        sensing_method: methods,
        reported_accuracy: { value: Number((70 + rand() * 28).toFixed(1)), unit: '%' },
        deployment_months: { value: 1 + Math.floor(rand() * 30), unit: 'months' },
        open_data: rand() > 0.55,
        main_limitation: { quote: limitationQuote, page: limitationPage },
      },
      quality: {
        rigor: 1 + Math.floor(rand() * 5),
        reporting: 1 + Math.floor(rand() * 5),
        bias_control: 1 + Math.floor(rand() * 5),
      },
      verifiedQuotes: [
        {
          fieldKey: 'main_limitation',
          pageNumber: limitationPage,
          quoteText: limitationQuote,
          verified: true,
        },
      ],
    };
  });
}

export function buildSampleSnapshotV2(): SlrViewerSnapshotV2 {
  const records = buildRecords();
  const count = (b: string) => records.filter((r) => r.provenanceBadge === b).length;
  const projectId = 'sample-edge-sensing-2024';
  const raw = {
    schemaVersion: '2.0.0',
    format: 'slr-viewer',
    projectId,
    projectTitle: 'Sample: Edge Analytics for Environmental Sensing (synthetic)',
    domainContext: 'Environmental sensing & edge analytics',
    protocol: {
      id: 'protocol-sample-v1',
      projectId,
      version: '1.1.0',
      status: 'FROZEN',
      domainContext: 'Environmental sensing & edge analytics',
      researchQuestions: [
        { id: 'RQ1', question: 'Which sensing methods are evaluated for edge deployment?' },
        { id: 'RQ2', question: 'How are accuracy and deployment duration reported?' },
      ],
      inclusionCriteria: [
        { id: 'IC1', text: 'Reports an empirical evaluation on real or simulated sensor data.' },
        { id: 'IC2', text: 'Peer-reviewed or archived preprint, 2018 or later.' },
      ],
      exclusionCriteria: [
        { id: 'EC1', text: 'Position paper without an evaluation.' },
        { id: 'EC2', text: 'Full text unavailable in English.' },
      ],
      codebook: {
        version: '1.1',
        fields: [
          { key: 'study_design', label: 'Study design', description: 'Primary study design.', type: 'enum', required: true, enumValues: DESIGNS, requireQuoteGrounding: true },
          { key: 'application_domains', label: 'Application domains', description: 'Environmental domains addressed.', type: 'multi_enum', required: true, enumValues: DOMAINS, requireQuoteGrounding: true },
          { key: 'sensing_method', label: 'Sensing / analytics method', description: 'Methods evaluated.', type: 'multi_enum', required: true, enumValues: METHODS, requireQuoteGrounding: true },
          { key: 'reported_accuracy', label: 'Reported accuracy', description: 'Headline accuracy.', type: 'number_with_unit', required: false, unit: '%', requireQuoteGrounding: true },
          { key: 'deployment_months', label: 'Deployment duration', description: 'Months of field deployment.', type: 'number_with_unit', required: false, unit: 'months', requireQuoteGrounding: true },
          { key: 'open_data', label: 'Open data available', description: 'Dataset publicly available.', type: 'boolean', required: false, requireQuoteGrounding: false },
          { key: 'main_limitation', label: 'Main limitation', description: 'Limitation stated by the authors.', type: 'quote_anchored_text', required: false, requireQuoteGrounding: true },
        ],
      },
      consistencyRules: [],
      vizTemplateYaml: null,
      frozenAt: '2024-05-02T09:30:00.000Z',
      frozenHash: '5e1c0a9d7b3f48a2c6d1e0f9b8a7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b9',
    },
    amendments: [
      {
        id: 'amend-001',
        projectId,
        protocolVersionId: 'protocol-sample-v1',
        fieldPath: 'codebook.fields.sensing_method.enumValues',
        previousValue: METHODS.slice(0, 4),
        newValue: METHODS,
        rationale: 'Added "Time-series forecasting" after pilot screening revealed a recurring category.',
        author: 'reviewer-a',
        createdAt: '2024-05-20T14:00:00.000Z',
      },
    ],
    provenanceSummary: {
      totalIncluded: records.length,
      humanVerifiedCount: count('HUMAN_VERIFIED'),
      humanSupervisedUnanimousCount: count('HUMAN_SUPERVISED_UNANIMOUS'),
      pendingCount: count('PENDING'),
    },
    prismaCounts: {
      identifiedDatabases: 412,
      identifiedRegisters: 18,
      identifiedOtherMethods: 24,
      duplicatesRemoved: 61,
      automationIneligible: 12,
      otherRemovedBeforeScreening: 9,
      recordsScreened: 372,
      recordsExcludedTitleAbstract: 290,
      reportsSoughtForRetrieval: 82,
      reportsNotRetrieved: 6,
      reportsAssessedForEligibility: 76,
      'reportsExcluded:Wrong population': 14,
      'reportsExcluded:No quantitative outcome': 12,
      'reportsExcluded:Out of scope': 9,
      'reportsExcluded:Duplicate report': 5,
      studiesIncludedInReview: 36,
    },
    records,
    consistencyRuns: [
      {
        id: 'run-001',
        projectId,
        protocolVersionId: 'protocol-sample-v1',
        stage: 4,
        runGroupId: 'rg-sample-01',
        modelProfileIds: ['local-llama-a', 'local-llama-b', 'local-qwen-c'],
        fleissKappa: 0.71,
        krippendorffAlpha: 0.69,
        percentAgreement: 0.86,
        quoteGroundingRate: 0.94,
        createdAt: '2024-06-01T10:00:00.000Z',
      },
    ],
    exportedAt: '2024-06-15T12:00:00.000Z',
  };
  return SlrViewerSnapshotV2Schema.parse(raw);
}
