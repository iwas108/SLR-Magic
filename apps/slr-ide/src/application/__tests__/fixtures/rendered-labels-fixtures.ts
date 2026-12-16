export function extractRenderedText(html: string): string {
  let text = html.replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '');
  text = text.replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '');
  text = text.replace(/<code[^>]*>[\s\S]*?<\/code>/gi, '');
  text = text.replace(/<[^>]+>/g, ' ');
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&ldquo;/g, '"')
    .replace(/&rdquo;/g, '"')
    .replace(/&lsquo;/g, "'")
    .replace(/&rsquo;/g, "'")
    .replace(/&middot;/g, '·')
    .replace(/&nbsp;/g, ' ');
}

export const mockProtocol = {
  id: 'proto-1',
  projectId: 'proj-1',
  semver: '1.0.0',
  status: 'FROZEN' as const,
  frozenAt: '2026-10-19T00:00:00Z',
  criteria: [
    { code: 'EC-1', title: 'Publication type or language', stage: 'STAGE_1_TA' as const, description: 'EC1', defaultAction: 'EXCLUDE' as const },
    { code: 'EC-2', title: 'Digital twin definition or framing', stage: 'STAGE_1_TA' as const, description: 'EC2', defaultAction: 'EXCLUDE' as const },
    { code: 'EC-3', title: 'Edge deployment feasibility', stage: 'STAGE_1_TA' as const, description: 'EC3', defaultAction: 'EXCLUDE' as const },
    { code: 'EC-4', title: 'No model-based twin', stage: 'STAGE_2_FT' as const, description: 'EC4', defaultAction: 'EXCLUDE' as const },
    { code: 'EC-5', title: 'No physical counterpart', stage: 'STAGE_2_FT' as const, description: 'EC5', defaultAction: 'EXCLUDE' as const },
    { code: 'EC-6', title: 'No runtime evaluation on edge hardware', stage: 'STAGE_2_FT' as const, description: 'EC6', defaultAction: 'EXCLUDE' as const },
    { code: 'EC-7', title: 'No empirical fidelity or latency metric', stage: 'STAGE_2_FT' as const, description: 'EC7', defaultAction: 'EXCLUDE' as const },
    { code: 'EC-8', title: 'Pure simulation without physical anchor', stage: 'STAGE_2_FT' as const, description: 'EC8', defaultAction: 'EXCLUDE' as const },
    { code: 'EC-9', title: 'Secondary review or editorial', stage: 'STAGE_2_FT' as const, description: 'EC9', defaultAction: 'EXCLUDE' as const },
  ],
  prompts: {
    stage1: { systemPrompt: '', userPromptTemplate: '' },
    stage2: { systemPrompt: '', userPromptTemplate: '' },
    stage3: {
      systemPrompt: `
**QA-1 Aim and context.** Clear operational constraints.
**QA-2 Platform description.** Hardware and OS specifications.
**QA-3 Twin outputs.** Quantitative validation against counterpart.
**QA-4 Runtime metrics.** Execution time on edge device.
**QA-5 Baseline comparison.** Comparison against non-twin baseline.
**QA-6 Operational envelope.** Described operating bounds.
**QA-7 Threats to validity.** Limitations documented.
**QA-8 Reproducibility.** Open code or data.
`,
      userPromptTemplate: '',
    },
    stage4: { systemPrompt: '', userPromptTemplate: '' },
  },
  qaThresholds: { highThreshold: 6.0, moderateThreshold: 4.0 },
};

export const mockItem = {
  record: {
    id: '01JRECORD00000001XYZ00',
    projectId: 'proj-1',
    canonicalIntoId: null,
    title: 'Edge Digital Twin for Autonomous Greenhouse Microclimate Actuation',
    titleNorm: 'edge digital twin for autonomous greenhouse microclimate actuation',
    authors: 'Lovelace, A., Babbage, C.',
    venue: 'Computers and Electronics in Agriculture',
    year: 2025,
    doi: '10.1016/j.compag.2025.401',
    doiNorm: '10.1016/j.compag.2025.401',
    abstract: 'Sample abstract for testing.',
    sourceDb: 'Scopus',
    documentType: 'Article',
    authorKeywords: 'digital twin; edge',
    indexTerms: 'microclimate',
    dbRecordId: 'REC-1',
    citedByCount: 12,
    citationCount: 12,
    createdAt: '2026-10-19T00:00:00Z',
    updatedAt: '2026-10-19T00:00:00Z',
  },
  status: {
    recordId: '01JRECORD00000001XYZ00',
    effectiveDecision: 'INCLUDE' as const,
    effectivePrimaryCode: 'NONE' as const,
    source: 'AI' as const,
    needsHuman: false,
    disagreesWithV1: false,
    latestStageResult: {
      id: 'sr-1',
      runId: 'run-1',
      recordId: '01JRECORD00000001XYZ00',
      stage: 'STAGE_1' as const,
      decision: 'INCLUDE' as const,
      primaryCode: 'NONE' as const,
      allCodes: [],
      needsHumanReasons: [],
      confidenceScore: 0.95,
      tokensInput: 100,
      tokensOutput: 50,
      costUsd: 0.001,
      responseRaw: '{}',
      payload: {
        criteria: {
          EC1: { status: 'NOT_VIOLATED' as const, reasoning: 'Met', quotes: [] },
          EC2: { status: 'NOT_VIOLATED' as const, reasoning: 'Met', quotes: [] },
          EC3: { status: 'NOT_VIOLATED' as const, reasoning: 'Met', quotes: [] },
        },
        twin_label: 'DT_SELF' as const,
      },
      quoteChecks: [],
    },
    latestHumanDecision: null,
  },
  tags: [],
  referenceDecision: null,
  disagreesWithV1: false,
  activeFile: null,
  fullTextPages: [],
};

export const mockCodebook = {
  codebook_id: 'edge-dt-slr',
  version: '1.0.0',
  status: 'FROZEN',
  unit_of_analysis: 'One study',
  global_rules: [],
  fields: [
    {
      id: 'twin_label',
      section: 'Scope',
      rq: 'RQ1',
      type: 'single_choice' as const,
      question: 'How do the authors frame the system?',
      codes: [
        { code: 'DT_SELF', label: 'Self-labelled digital twin', definition: 'Authors call it a digital twin' },
        { code: 'DT_FUNCTIONAL', label: 'Functional twin, not labelled', definition: 'Model synchronized with live data' },
      ],
    },
  ],
};

export const mockCodingItem = {
  record: mockItem.record,
  codingRecord: {
    id: 'cr-1',
    recordId: mockItem.record.id,
    projectId: 'proj-1',
    protocolVersionId: 'proto-1',
    status: 'VALID' as const,
    coderType: 'AI' as const,
    coderId: 'gemini-1.5-pro',
    payload: {
      evidence: [{ id: 'E1', quote: 'test quote', location: 'Page 1', quote_verified: 'EXACT' as const }],
      fields: { twin_label: { codes: ['DT_SELF'], evidence_ids: ['E1'] } },
    },
    derived: {
      lowest_twin_tier: 'MCU' as const,
      agri_label: 'AGRI_CEA' as const,
      full_footprint: true,
      hil_flag: false,
      status_LATENCY: 'R' as const,
      status_MEMORY: 'M' as const,
      status_ENERGY: 'N' as const,
      status_THERMAL: 'N' as const,
      status_NETWORK: 'N' as const,
      status_COMPUTE_UTIL: 'N' as const,
      status_SIZE_MASS: 'N' as const,
    },
    validation: { status: 'VALID' as const, flags: [], unverifiedQuotes: [] },
  },
  fullTextSnippet: 'Full text snippet',
  hasFullText: true,
};
