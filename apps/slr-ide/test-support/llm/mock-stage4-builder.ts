import type { Stage4FieldEntry, Stage4ItemListItem, Stage4Payload } from '@/domain/coding/types';

const CANONICAL_PAGE_MAP: ReadonlyArray<{ readonly match: string; readonly page: number }> = [
  { match: 'paradigm shift', page: 1 },
  { match: 'kalman filter (ekf)', page: 4 },
  { match: 'stm32h743zi', page: 6 },
  { match: '2048 kb embedded flash', page: 6 },
  { match: '128 kb of zero-wait-state', page: 7 },
  { match: 'canopen fd', page: 8 },
  { match: 'calibrated motor test stand', page: 9 },
  { match: 'maximum observed wcet of 124.6', page: 11 },
  { match: 'continuously for two hours', page: 14 },
  { match: '385 mw at 3.3v', page: 17 },
];

function extractFullText(userPrompt: string): string {
  const withoutNotice = userPrompt.split('\n\n[VALIDATOR REPAIR NOTICE]')[0] ?? userPrompt;
  const ftIdx = withoutNotice.indexOf('Full text:');
  return (ftIdx >= 0 ? withoutNotice.slice(ftIdx + 'Full text:'.length) : withoutNotice).trim();
}

function findSentence(
  fullText: string,
  keywords: readonly string[],
  fallback: string,
  fallbackIndex = 0
): string {
  const sentences = fullText
    .replace(/\[Page\s+\d+\]/gi, '\n')
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => s.length > 5);

  for (const s of sentences) {
    if (keywords.some((kw) => s.toLowerCase().includes(kw.toLowerCase()))) return s;
  }

  // If fullText has sentences from an actual paper but no keywords matched,
  // pick one of the paper's actual sentences so quotes remain 100% verbatim!
  if (sentences.length > 0) {
    return sentences[fallbackIndex % sentences.length]!;
  }

  return fallback;
}

function findPage(fullText: string, sentence: string): number {
  const idx = fullText.indexOf(sentence);
  if (idx >= 0) {
    const before = fullText.slice(0, idx);
    const matches = [...before.matchAll(/\[Page\s+(\d+)\]/gi)];
    if (matches.length > 0) {
      const last = matches[matches.length - 1];
      if (last && last[1]) return parseInt(last[1], 10);
    }
  }
  const sLow = sentence.toLowerCase();
  for (const entry of CANONICAL_PAGE_MAP) {
    if (sLow.includes(entry.match)) return entry.page;
  }
  return 1;
}

export function isStage4Schema(schema: Record<string, unknown>): boolean {
  const props = schema.properties as Record<string, unknown> | undefined;
  return Boolean(props && 'evidence' in props && 'fields' in props);
}

function getStage4SchemaFieldProps(
  responseSchema?: Record<string, unknown>
): Record<string, Record<string, unknown>> | undefined {
  const topProps = responseSchema?.properties as Record<string, unknown> | undefined;
  const fieldsObj = topProps?.fields as Record<string, unknown> | undefined;
  return fieldsObj?.properties as Record<string, Record<string, unknown>> | undefined;
}

function getModelItemSubfieldProps(
  fieldProps?: Record<string, Record<string, unknown>>
): Record<string, unknown> | undefined {
  const modelsProps = fieldProps?.models?.properties as Record<string, unknown> | undefined;
  const itemsObj = modelsProps?.items as Record<string, unknown> | undefined;
  const itemDef = itemsObj?.items as Record<string, unknown> | undefined;
  return itemDef?.properties as Record<string, unknown> | undefined;
}

export function buildMockStage4Payload(
  userPrompt: string,
  responseSchema?: Record<string, unknown>
): Stage4Payload {
  const fullText = extractFullText(userPrompt);
  const lower = userPrompt.toLowerCase();
  const isUnverified = userPrompt.includes('[SIMULATE_STAGE4_UNVERIFIED_QUOTE]');
  const isOther = userPrompt.includes('[SIMULATE_STAGE4_OTHER]') || lower.includes('aquaculture');
  const isAgri = lower.includes('greenhouse') || lower.includes('agriculture') || lower.includes('agri');

  const q1 = findSentence(fullText, ['paradigm shift', 'microsecond-scale closed-loop'], 'Edge digital twins represent a paradigm shift in industrial condition monitoring and cyber-physical drive control.', 0);
  const q2 = findSentence(fullText, ['stm32h743zi dual-core', 'stm32h743zi'], 'The embedded twin executes on an STM32H743ZI dual-core microcontroller.', 1);
  const q3 = findSentence(fullText, ['maximum observed wcet of 124.6', '124.6 µs', '124.6 us'], 'High-resolution on-chip DWT cycle counters measured execution times across 1,000,000 consecutive filter cycles. The mean execution duration was 118.2 μs with a maximum observed WCET of 124.6 μs.', 2);
  const q4 = findSentence(fullText, ['128 kb of zero-wait-state', '512 kb of data tightly coupled memory'], 'State vectors and covariance matrices reside in 128 KB of zero-wait-state Instruction Tightly Coupled Memory (ITCM) and 512 KB of Data Tightly Coupled Memory (DTCM).', 3);
  const q5 = findSentence(fullText, ['385 mw at 3.3v', 'active electrical power consumption'], 'Total active electrical power consumption of the dual-core microcontroller during maximum computation load was measured at 385 mW at 3.3V supply.', 4);
  const q6 = findSentence(fullText, ['calibrated motor test stand', 'regenerative dynamometer'], 'Experimental validation was performed on a calibrated motor test stand featuring a 3.7 kW four-pole induction machine (Siemens 1LE1001-1BB2) mechanically coupled via a torsional torque transducer to a 10 kW regenerative dynamometer.', 5);
  const q7 = findSentence(fullText, ['2048 kb embedded flash', '2048 kb', '2048'], 'The secondary ARM Cortex-M4 core runs at 240 MHz and manages non-deterministic tasks including asynchronous protocol framing, MQTT client updates, and persistent logging constrained to 2048 KB embedded flash storage.', 6);
  const q8 = findSentence(fullText, ['continuously for two hours', 'integrator drift and numerical saturation'], 'To test long-term integrator drift and numerical saturation, the drive operated continuously for two hours under 110% rated current load in an environmental chamber stabilized at 40°C ambient.', 7);
  const q9 = findSentence(fullText, ['extended kalman filter (ekf) formulation estimates', 'extended kalman filter (ekf) formulation'], 'To accommodate measurement noise from variable-frequency PWM inverter drives, an extended Kalman filter (EKF) formulation estimates five continuous state variables: d-q stator currents, d-q rotor fluxes, and rotor angular velocity.', 8);
  const q10 = findSentence(fullText, ['canopen fd interface operating at 5 mbps', 'canopen fd interface operating'], 'External telemetry supports dual redundant links: a CANopen FD interface operating at 5 Mbps nominal bit rate with 64-byte payload frames, and an IEEE 802.1AS Time-Sensitive Networking (TSN) 100BASE-TX Ethernet MAC.', 9);

  const p1 = findPage(fullText, q1);
  const p2 = findPage(fullText, q2);
  const p3 = findPage(fullText, q3);
  const p4 = findPage(fullText, q4);
  const p5 = findPage(fullText, q5);
  const p6 = findPage(fullText, q6);
  const p7 = findPage(fullText, q7);
  const p8 = findPage(fullText, q8);
  const p9 = findPage(fullText, q9);
  const p10 = findPage(fullText, q10);

  const evidence = [
    { id: 'E1', quote: isUnverified ? 'completely fabricated unverified quote text that does not exist' : q1, location: isUnverified ? 'Page 99' : `Page ${p1}` },
    { id: 'E2', quote: q2, location: `Page ${p2}` },
    { id: 'E3', quote: q3, location: `Page ${p3}` },
    { id: 'E4', quote: q4, location: `Page ${p4}` },
    { id: 'E5', quote: q5, location: `Page ${p5}` },
    { id: 'E6', quote: q6, location: `Page ${p6}` },
    { id: 'E7', quote: q7, location: `Page ${p7}` },
    { id: 'E8', quote: q8, location: `Page ${p8}` },
    { id: 'E9', quote: q9, location: `Page ${p9}` },
    { id: 'E10', quote: q10, location: `Page ${p10}` },
  ];

  const schemaFields = getStage4SchemaFieldProps(responseSchema);
  const usePhysicalFootprint = Boolean(schemaFields && 'physical_footprint' in schemaFields);
  const useEnclosure = !schemaFields || 'enclosure' in schemaFields;
  const modelItemProps = getModelItemSubfieldProps(schemaFields);
  const includeV2ModelFields = Boolean(
    usePhysicalFootprint || (modelItemProps && ('function' in modelItemProps || 'model_update' in modelItemProps))
  );

  const modelItem: Stage4ItemListItem = includeV2ModelFields
    ? {
        name_verbatim: 'Extended Kalman Filter',
        family: 'ESTIMATOR',
        function: 'STATE_ESTIMATION',
        device_ref: 'H1',
        model_update: 'STATIC',
        role: 'DEPLOYED',
        host: 'EDGE',
        asset_nature: 'PHYSICAL',
        accuracy_reporting: 'ON_TARGET',
        accuracy_metric_verbatim: 'RMSE 0.05',
        location: `Page ${p9}`,
        evidence_text: q9,
        evidence_ids: ['E9'],
      }
    : {
        name_verbatim: 'Extended Kalman Filter',
        family: 'ESTIMATOR',
        role: 'DEPLOYED',
        host: 'EDGE',
        asset_nature: 'PHYSICAL',
        accuracy_reporting: 'ON_TARGET',
        accuracy_metric_verbatim: 'RMSE 0.05',
        location: `Page ${p9}`,
        evidence_text: q9,
        evidence_ids: ['E9'],
      };

  const fields: Record<string, Stage4FieldEntry> = {
    twin_label: { codes: [lower.includes('digital twin') ? 'DT_SELF' : 'DT_FUNCTIONAL'], evidence_ids: ['E1'] },
    domain: isOther ? { codes: ['OTHER'], other_text: 'Precision Aquaculture', evidence_ids: ['E1'] } : { codes: [isAgri ? 'AGRI_CEA' : 'MANUF'], evidence_ids: ['E1'] },
    hardware_units: {
      status: 'CODED',
      items: [
        usePhysicalFootprint
          ? {
              unit_id: 'H1',
              role: 'TWIN_HOST',
              tier: 'MCU',
              model_verbatim: 'STM32H743ZI',
              spec_verbatim: 'ARM Cortex-M7 at 480 MHz',
              cost_verbatim: '',
              location: `Page ${p2}`,
              evidence_ids: ['E2'],
            }
          : {
              unit_id: 'H1',
              role: 'TWIN_HOST',
              tier: 'MCU',
              device_name: 'STM32H7',
              model_verbatim: 'STM32H743ZI',
              location: `Page ${p2}`,
              evidence_text: q2,
              evidence_ids: ['E2'],
            },
      ],
    },
    topology: { codes: ['EDGE_ONLY'], evidence_ids: ['E1'] },
    runtime_measurements: {
      status: 'CODED',
      items: [
        { dimension: 'LATENCY', metric_type: 'LAT_STEP', statistic: 'MAX', scope: 'DEVICE', device_ref: 'H1', configuration: 'final', deployed: true, metric_verbatim: 'inference latency', metric: 'inference latency', value: '124.6', unit: 'µs', measured_on: lower.includes('on target') ? 'TARGET' : 'HOST', phase: 'RUNTIME', location: `Page ${p3}`, evidence_text: q3, evidence_ids: ['E3'] },
        { dimension: 'MEMORY', metric_type: 'MEM_RAM', statistic: 'NOT_STATED', scope: 'DEVICE', device_ref: 'H1', configuration: 'final', deployed: true, metric_verbatim: 'RAM footprint', metric: 'RAM footprint', value: '128', unit: 'KB', measured_on: 'TARGET', phase: 'RUNTIME', location: `Page ${p4}`, evidence_text: q4, evidence_ids: ['E4'] },
        { dimension: 'ENERGY', metric_type: 'EN_POWER', statistic: 'MAX', scope: 'DEVICE', device_ref: 'H1', configuration: 'final', deployed: true, metric_verbatim: 'active power', metric: 'active power', value: '385', unit: 'mW', measured_on: 'TARGET', phase: 'RUNTIME', location: `Page ${p5}`, evidence_text: q5, evidence_ids: ['E5'] },
      ],
    },
    resource_budget: {
      status: 'CODED',
      items: [
        { resource: 'Flash storage', limit_value: '2048', unit: 'KB', location: `Page ${p7}`, evidence_text: q7, evidence_ids: ['E7'] },
        { resource: 'DTCM memory', limit_value: '512', unit: 'KB', location: `Page ${p4}`, evidence_text: q4, evidence_ids: ['E4'] },
      ],
      evidence_ids: ['E7', 'E4'],
      confidence: 'HIGH',
      needs_review: false,
    },
    power_source: { codes: ['MAINS'], evidence_ids: ['E5'] },
    test_setting: { codes: ['LAB'], evidence_ids: ['E6'] },
    trial_duration: { status: 'CODED', value: '2', unit: 'h', single_run: true, location: `Page ${p8}`, evidence_text: q8, evidence_ids: ['E8'] },
    physical_twin_type: { codes: ['REAL'], evidence_ids: ['E6'] },
    models: { status: 'CODED', items: [modelItem] },
    optimisation: { codes: ['NONE'], evidence_ids: ['E1'] },
    actuation: { codes: ['ADVISORY'], evidence_ids: ['E1'] },
    control_paradigm: { codes: ['NA'], evidence_ids: [] },
    protocols: {
      status: 'CODED',
      items: [{ name_verbatim: 'CANopen FD', layer: 'LINK', location: `Page ${p10}`, evidence_text: q10, evidence_ids: ['E10'] }],
    },
    data_model: { codes: ['NR'], evidence_ids: [] },
    barriers: { codes: ['NR'], evidence_ids: [] },
  };
  if (useEnclosure) {
    fields.enclosure = { codes: ['NR'], evidence_ids: [] };
  }
  if (usePhysicalFootprint) {
    fields.physical_footprint = { status: 'NR', items: [], confidence: 'HIGH', needs_review: false };
  }

  return { evidence, fields };
}
