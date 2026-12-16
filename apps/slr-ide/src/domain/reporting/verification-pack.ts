import { deriveCodingVariables } from '../coding/derive';
import { buildHardwareMap, checkItemMeetsV2R, RUNTIME_DIMENSIONS_V2 } from '../coding/derive-v2-constants';
import { escapeCsv } from '../coding/exports-columns';
import { isStage4FieldItemList, type CodingRecordEntity } from '../coding/types';
import type { CodebookDef } from '../coding/validate';
import type { EffectiveScreeningStatus, Stage2Payload, StageQuoteLocationItem } from '../screening/types';
import type {
  VerificationPackDerivedFlags,
  VerificationPackDocument,
  VerificationPackHardwareUnit,
  VerificationPackIncludeItem,
  VerificationPackModelItem,
  VerificationPackRecordInput,
  VerificationPackRuntimeItem,
  VerificationPackStage2Criterion,
} from './verification-pack-types';

export type {
  VerificationPackDerivedFlags,
  VerificationPackDocument,
  VerificationPackHardwareUnit,
  VerificationPackIncludeItem,
  VerificationPackModelItem,
  VerificationPackRecordInput,
  VerificationPackRuntimeItem,
  VerificationPackStage2Criterion,
};

const EC_KEYS = [
  { key: 'EC4', label: 'EC-4' },
  { key: 'EC5', label: 'EC-5' },
  { key: 'EC6', label: 'EC-6' },
  { key: 'EC7', label: 'EC-7' },
  { key: 'EC8', label: 'EC-8' },
  { key: 'EC9', label: 'EC-9' },
] as const;

function buildStage2Criteria(stage2Status: EffectiveScreeningStatus): VerificationPackIncludeItem['stage2']['criteria'] {
  const sr = stage2Status.latestStageResult;
  const payload = sr?.payload as Partial<Stage2Payload> | undefined;
  const criteriaObj = payload?.criteria as Record<string, { status?: string; reasoning?: string; quotes?: StageQuoteLocationItem[]; needs_human?: boolean }> | undefined;
  const result = {} as Record<'EC-4' | 'EC-5' | 'EC-6' | 'EC-7' | 'EC-8' | 'EC-9', VerificationPackStage2Criterion | null>;
  for (const { key, label } of EC_KEYS) {
    const c = criteriaObj?.[key];
    result[label] = c
      ? {
          status: String(c.status ?? ''),
          rationale: String(c.reasoning ?? ''),
          quotes: Array.isArray(c.quotes)
            ? c.quotes.map((q) => ({ quote: String(q.quote ?? ''), location: String(q.location ?? '') }))
            : [],
          needs_human: Boolean(c.needs_human),
        }
      : null;
  }
  return result;
}

function buildStage4Block(coding: CodingRecordEntity | null, codebook: CodebookDef): VerificationPackIncludeItem['stage4'] {
  if (!coding) return null;
  const effectiveCodebook = { ...codebook, version: coding.codebookVersion || codebook.version || '2.3.0' };
  const derived = deriveCodingVariables(coding.payload, effectiveCodebook);
  const fields = coding.payload.fields ?? {};
  const hardwareEntry = fields['hardware_units'];
  const hardwareRaw = hardwareEntry && isStage4FieldItemList(hardwareEntry) && hardwareEntry.status === 'CODED' ? hardwareEntry.items : [];
  const runtimeEntry = fields['runtime_measurements'];
  const runtimeRaw = runtimeEntry && isStage4FieldItemList(runtimeEntry) && runtimeEntry.status === 'CODED' ? runtimeEntry.items : [];
  const modelsEntry = fields['models'];
  const modelsRaw = modelsEntry && isStage4FieldItemList(modelsEntry) && modelsEntry.status === 'CODED' ? modelsEntry.items : [];

  const hwMap = buildHardwareMap(hardwareRaw);
  const evidenceById = new Map((coding.payload.evidence ?? []).map((ev) => [ev.id, ev]));

  const rmn_by_dimension: Record<string, 'R' | 'M' | 'N'> = {};
  const r_count_by_dimension: Record<string, number> = {};
  for (const dim of RUNTIME_DIMENSIONS_V2) {
    const val = String(derived[`status_${dim}`] ?? 'N');
    rmn_by_dimension[dim] = val === 'R' ? 'R' : val === 'M' ? 'M' : 'N';
    r_count_by_dimension[dim] = 0;
  }

  const runtime_measurements: VerificationPackRuntimeItem[] = runtimeRaw.map((item) => {
    const isR = checkItemMeetsV2R(item, hwMap);
    const dim = String(item.dimension ?? '').trim().toUpperCase();
    if (isR && Object.prototype.hasOwnProperty.call(r_count_by_dimension, dim)) {
      r_count_by_dimension[dim] = (r_count_by_dimension[dim] as number) + 1;
    }
    const evIds = Array.isArray(item.evidence_ids) ? item.evidence_ids.map(String) : [];
    const quotes = evIds.map((id) => evidenceById.get(id)?.quote ?? '').filter((q) => q.length > 0);
    const firstEvLoc = evIds.map((id) => evidenceById.get(id)?.location ?? '').find((loc) => loc.length > 0) ?? '';
    return {
      dimension: dim,
      metric_type: String(item.metric_type ?? ''),
      metric_verbatim: String(item.metric_verbatim ?? ''),
      value: String(item.value ?? ''),
      unit: String(item.unit ?? ''),
      statistic: String(item.statistic ?? ''),
      scope: String(item.scope ?? ''),
      measured_on: String(item.measured_on ?? ''),
      phase: String(item.phase ?? ''),
      device_ref: String(item.device_ref ?? ''),
      quote: quotes.length > 0 ? quotes.join(' | ') : null,
      location: String(item.location ?? '').trim() || firstEvLoc,
      evidence_ids: evIds,
      rmn: isR ? 'R' : 'M',
    };
  });

  const validation_flags = Array.from(new Set((coding.validation?.flags ?? []).map((f) => f.rule))).sort();
  const active_flags: string[] = [];
  const flagChecks: Array<[string, unknown]> = [
    ['NO_R_DESPITE_EC6', derived.NO_R_DESPITE_EC6],
    ['TARGET_NOT_EDGE_TWIN_HOST', derived.TARGET_NOT_EDGE_TWIN_HOST],
    ['off_edge_twin_host', derived.off_edge_twin_host],
    ['hil_flag', derived.hil_flag],
    ['partial_emulation_flag', derived.partial_emulation_flag],
    ['core_triad_R', derived.core_triad_R],
    ['updated_on_edge', derived.updated_on_edge === true],
    ['accuracy_off_target_after_optimisation', derived.accuracy_off_target_after_optimisation === true],
  ];
  for (const [name, enabled] of flagChecks) {
    if (enabled) active_flags.push(name);
  }
  for (const vf of validation_flags) {
    if (!active_flags.includes(vf)) active_flags.push(vf);
  }

  return {
    coding_id: coding.id,
    coder_type: coding.coderType,
    status: coding.status,
    codebook_version: coding.codebookVersion,
    created_at: coding.createdAt,
    rmn_by_dimension,
    r_count_by_dimension,
    runtime_measurements,
    hardware_units: hardwareRaw.map((h) => ({
      unit_id: String(h.unit_id ?? ''),
      model_verbatim: String(h.model_verbatim ?? ''),
      tier: String(h.tier ?? ''),
      role: String(h.role ?? ''),
    })),
    models: modelsRaw.map((m) => ({
      name_verbatim: String(m.name_verbatim ?? ''),
      family: String(m.family ?? ''),
      function: String(m.function ?? ''),
      host: String(m.host ?? ''),
      role: String(m.role ?? ''),
      device_ref: String(m.device_ref ?? ''),
    })),
    derived_flags: {
      NO_R_DESPITE_EC6: Boolean(derived.NO_R_DESPITE_EC6),
      TARGET_NOT_EDGE_TWIN_HOST: Boolean(derived.TARGET_NOT_EDGE_TWIN_HOST),
      off_edge_twin_host: Boolean(derived.off_edge_twin_host),
      hil_flag: Boolean(derived.hil_flag),
      partial_emulation_flag: Boolean(derived.partial_emulation_flag),
      core_triad_R: Boolean(derived.core_triad_R),
      updated_on_edge: (derived.updated_on_edge === true || derived.updated_on_edge === false || derived.updated_on_edge === 'NR')
        ? derived.updated_on_edge
        : Boolean(derived.updated_on_edge),
      accuracy_off_target_after_optimisation:
        derived.accuracy_off_target_after_optimisation === true ||
        derived.accuracy_off_target_after_optimisation === false ||
        derived.accuracy_off_target_after_optimisation === 'NR'
          ? derived.accuracy_off_target_after_optimisation
          : false,
      validation_flags,
      active_flags,
    },
  };
}

export function normalizePdfStoredPath(
  relativePath: string | null | undefined
): string | null {
  if (typeof relativePath !== 'string') return null;
  const trimmed = relativePath.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
  if (!trimmed) return null;
  if (trimmed.startsWith('pdfs/')) {
    const stripped = trimmed.slice('pdfs/'.length);
    return stripped.length > 0 ? stripped : null;
  }
  return trimmed;
}

export function buildVerificationPack(input: {
  readonly projectId: string;
  readonly exportedAt: string;
  readonly protocolVersionId: string | null;
  readonly protocolSemver: string | null;
  readonly records: readonly VerificationPackRecordInput[];
}): {
  readonly document: VerificationPackDocument;
  readonly includesJson: string;
  readonly includesCsv: string;
} {
  const sorted = [...input.records].sort((a, b) => a.record.id.localeCompare(b.record.id));
  const includes: VerificationPackIncludeItem[] = sorted.map((entry) => {
    const s2Payload = entry.stage2Status.latestStageResult?.payload as Partial<Stage2Payload> | undefined;
    const hum = entry.stage2Status.latestHumanDecision;
    return {
      record_id: entry.record.id,
      short_id: entry.record.id.slice(-8),
      title: entry.record.title,
      authors: entry.record.authors ?? '',
      year: entry.record.year ?? null,
      doi: entry.record.doi ?? null,
      pdf_filename: entry.pdfFilename,
      pdf_stored_path: entry.pdfStoredPath,
      ...(entry.pdfOriginalPath ? { pdf_original_path: entry.pdfOriginalPath } : {}),
      stage2: {
        decision: entry.stage2Status.effectiveDecision,
        source: entry.stage2Status.source,
        primary_code: entry.stage2Status.effectivePrimaryCode,
        all_codes: entry.stage2Status.effectiveAllCodes,
        human_rationale: hum ? hum.rationale : null,
        human_decided_at: hum ? hum.createdAt : null,
        model_decision: entry.stage2Status.latestStageResult?.decision ?? null,
        twin_label: typeof s2Payload?.twin_label === 'string' ? s2Payload.twin_label : null,
        hil: typeof s2Payload?.hil === 'boolean' ? s2Payload.hil : null,
        criteria: buildStage2Criteria(entry.stage2Status),
      },
      stage4: entry.stage4BlindLocked ? null : buildStage4Block(entry.codingRecord, entry.codebook),
      ...(entry.stage4BlindLocked ? { stage4_blind_locked: true } : {}),
    };
  });

  const document: VerificationPackDocument = {
    schema_version: 'm5.40-verification-pack-v1',
    project_id: input.projectId,
    exported_at: input.exportedAt,
    protocol_version_id: input.protocolVersionId,
    protocol_semver: input.protocolSemver,
    included_count: includes.length,
    includes,
  };

  const csvHeader = [
    'id', 'title', 'pdf_filename', 'pdf_stored_path', 'pdf_original_path',
    ...RUNTIME_DIMENSIONS_V2.map((dim) => `r_count_${dim}`),
    'flags',
  ].join(',');
  const csvLines = [csvHeader];
  for (const item of includes) {
    const rCounts = RUNTIME_DIMENSIONS_V2.map((dim) => {
      const val = item.stage4 ? item.stage4.r_count_by_dimension[dim] : 0;
      return String(typeof val === 'number' ? val : 0);
    });
    const flagsCell = item.stage4_blind_locked
      ? 'BLIND_LOCKED'
      : item.stage4
        ? item.stage4.derived_flags.active_flags.join('; ')
        : 'UNCODED';
    csvLines.push(
      [
        item.record_id,
        item.title,
        item.pdf_filename ?? '',
        item.pdf_stored_path ?? '',
        item.pdf_original_path ?? '',
        ...rCounts,
        flagsCell,
      ]
        .map(escapeCsv)
        .join(',')
    );
  }

  return {
    document,
    includesJson: `${JSON.stringify(document, null, 2)}\n`,
    includesCsv: `${csvLines.join('\n')}\n`,
  };
}
