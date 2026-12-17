import type {
  AppSettingsRepositoryPort,
  AuditEventRepositoryPort,
  FulltextRepositoryPort,
  IdentificationRepositoryPort,
  ProtocolRepositoryPort,
  ScreeningRepositoryPort,
  ValidationRepositoryPort,
} from '@/application/ports';
import type { CodingRepositoryPort } from '@/application/ports/coding-ports';
import { resolveStage4BlindLockState } from './independent-core-blindness';
import {
  computeCohenKappaCategorical,
  computeMultiChoiceAgreement,
  generateAgreementReportCsv,
  type ExcludedIncompletePair,
  type FieldAgreementReportItem,
} from '@/domain/coding/agreement';
import {
  isCodebookAtLeast220,
  parseCodebookMajorVersion,
  RUNTIME_DIMENSIONS,
  RUNTIME_DIMENSIONS_V2,
  V2_EDGE_TIERS,
} from '@/domain/coding/derive';
import {
  isBlindCoreCodingRole,
  isStage4FieldItemList,
  type CodingRecordEntity,
} from '@/domain/coding/types';
import type { CodebookDef } from '@/domain/coding/validate';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import { computeWilsonCi95 } from '@/domain/validation/agreement-stats';
import {
  normalizeTrialDurationKey,
  normalizeUnit,
} from '@/domain/validation/coding-item-comparison';
import {
  appendV2DerivedAgreementRows,
  computePairSetJaccard,
  normalizeGenericMeasurementKey,
  normalizeNumString,
  normalizeScalarAgreementVal,
  pushJaccardItem,
  pushKappaItem,
  type PairedEntity,
} from './coding-agreement-helpers';

export interface CodingAgreementDeps {
  readonly protocols: ProtocolRepositoryPort;
  readonly coding: CodingRepositoryPort;
  readonly validation?: ValidationRepositoryPort;
  readonly appSettings?: AppSettingsRepositoryPort;
  readonly identification?: IdentificationRepositoryPort;
  readonly screening?: ScreeningRepositoryPort;
  readonly fulltexts?: FulltextRepositoryPort;
  readonly auditEvents?: AuditEventRepositoryPort;
}

export class CodingAgreementUseCases {
  constructor(private readonly deps: CodingAgreementDeps) {}

  computeCodingAgreement(
    projectIdOrRecords1: string | readonly CodingRecordEntity[],
    _records2?: readonly CodingRecordEntity[],
    results?: readonly FieldAgreementReportItem[]
  ): string {
    if (typeof projectIdOrRecords1 !== 'string') {
      return generateAgreementReportCsv(results ?? []);
    }
    const projectId = projectIdOrRecords1;
    const protocols = this.deps.protocols.listByProject(projectId);
    const activeProto = selectActiveProtocolVersion(protocols);
    const codebook = (activeProto?.codebook ?? { fields: [] }) as unknown as CodebookDef;

    const lockedIds = resolveStage4BlindLockState(this.deps, projectId).lockedRecordIds;
    const allRecords = this.deps.coding.listAll(projectId);
    const byPaper = new Map<string, { ai?: CodingRecordEntity; human?: CodingRecordEntity }>();
    for (const r of allRecords) {
      if (r.supersededBy !== null || lockedIds.has(r.recordId) || isBlindCoreCodingRole(r.codingRole)) continue;
      if (activeProto && r.protocolVersionId && r.protocolVersionId !== activeProto.id) continue;
      const existing = byPaper.get(r.recordId) ?? {};
      if (r.coderType === 'AI' && (!existing.ai || r.createdAt > existing.ai.createdAt)) {
        existing.ai = r;
      } else if (r.coderType === 'HUMAN' && (!existing.human || r.createdAt > existing.human.createdAt)) {
        existing.human = r;
      }
      byPaper.set(r.recordId, existing);
    }

    const paired: PairedEntity[] = [];
    const excludedIncomplete: ExcludedIncompletePair[] = [];
    for (const [recordId, entry] of byPaper.entries()) {
      if (!entry.ai || !entry.human) continue;
      if (entry.human.status === 'INCOMPLETE' || entry.ai.status === 'INCOMPLETE') {
        const who = entry.human.status === 'INCOMPLETE' ? 'human' : 'AI';
        excludedIncomplete.push({ recordId, reason: `${who} coding is INCOMPLETE` });
        continue;
      }
      paired.push({ ai: entry.ai, human: entry.human });
    }

    const items: FieldAgreementReportItem[] = [];
    let isV2 = false;
    try {
      isV2 = parseCodebookMajorVersion(codebook?.version) === 2;
    } catch {
      isV2 = false;
    }

    for (const field of codebook.fields ?? []) {
      if (field.type === 'single_choice') {
        const pairs = paired.map((p) => {
          const fAi = p.ai.payload.fields[field.id];
          const fHu = p.human.payload.fields[field.id];
          const cAi = fAi && 'codes' in fAi && fAi.codes?.[0] ? fAi.codes[0].trim().toUpperCase() : 'NR';
          const cHu = fHu && 'codes' in fHu && fHu.codes?.[0] ? fHu.codes[0].trim().toUpperCase() : 'NR';
          return { raterA: cAi, raterB: cHu };
        });
        pushKappaItem(items, field.id, field.type, computeCohenKappaCategorical(pairs), "Cohen's kappa (unweighted, categorical)");
      } else if (field.type === 'multi_choice') {
        const pairs = paired.map((p) => {
          const fAi = p.ai.payload.fields[field.id];
          const fHu = p.human.payload.fields[field.id];
          const cAi = fAi && 'codes' in fAi && fAi.codes ? fAi.codes.map((c) => c.trim().toUpperCase()) : [];
          const cHu = fHu && 'codes' in fHu && fHu.codes ? fHu.codes.map((c) => c.trim().toUpperCase()) : [];
          return { raterA: cAi, raterB: cHu };
        });
        const allCodes = (field.codes ?? []).map((c) => c.code.trim().toUpperCase());
        const res = computeMultiChoiceAgreement(pairs, allCodes);
        const exactMatches = pairs.filter(
          (p) => p.raterA.length === p.raterB.length && p.raterA.every((x) => p.raterB.includes(x))
        ).length;
        const pO = pairs.length > 0 ? exactMatches / pairs.length : 1;
        items.push({
          fieldId: field.id,
          fieldType: field.type,
          n: res.n,
          percentAgreement: Math.round(pO * 10000) / 10000,
          percentAgreementCi95: computeWilsonCi95(exactMatches, pairs.length),
          kappa: res.averageKappa,
          meanJaccard: res.meanJaccard,
          flagLowAgreement: res.averageKappa < 0.6,
          agreementMeasure: "Mean Jaccard and Average per-code Cohen's kappa",
        });
      } else if (field.type === 'boolean' || field.type === 'numeric' || field.type === 'free_text') {
        const fType = field.type;
        const pairs = paired.map((p) => ({
          raterA: normalizeScalarAgreementVal(fType, p.ai.payload.fields[field.id]),
          raterB: normalizeScalarAgreementVal(fType, p.human.payload.fields[field.id]),
        }));
        const measure = fType === 'boolean' ? "Cohen's kappa (boolean)" : fType === 'numeric' ? 'Normalized numeric match' : 'Normalized free-text match';
        pushKappaItem(items, field.id, fType, computeCohenKappaCategorical(pairs), measure);
      } else if (field.type === 'measurement') {
        const isDuration = field.id === 'trial_duration' || field.id.toLowerCase().includes('duration');
        const pairs = paired.map((p) => ({
          raterA: isDuration ? normalizeTrialDurationKey(p.ai.payload.fields[field.id]) : normalizeGenericMeasurementKey(field, p.ai.payload.fields[field.id]),
          raterB: isDuration ? normalizeTrialDurationKey(p.human.payload.fields[field.id]) : normalizeGenericMeasurementKey(field, p.human.payload.fields[field.id]),
        }));
        pushKappaItem(items, field.id, field.type, computeCohenKappaCategorical(pairs), isDuration ? 'Normalized duration match (seconds)' : 'Normalized measurement match');
      } else if (field.id === 'runtime_measurements') {
        const pairs: Array<{ raterA: string; raterB: string }> = [];
        const dims = isV2 ? RUNTIME_DIMENSIONS_V2 : RUNTIME_DIMENSIONS;
        for (const p of paired) {
          for (const dim of dims) {
            const sAi = p.ai.derived?.[`status_${dim}`] ?? 'N';
            const sHu = p.human.derived?.[`status_${dim}`] ?? 'N';
            pairs.push({ raterA: String(sAi), raterB: String(sHu) });
          }
        }
        pushKappaItem(items, field.id, field.type, computeCohenKappaCategorical(pairs), 'Derived R/M/N status per dimension kappa');
      } else if (field.id === 'hardware_units' && isV2) {
        const res = computePairSetJaccard(paired, (entity) => {
          const f = entity.payload.fields['hardware_units'];
          const tiers = new Set<string>();
          if (f && isStage4FieldItemList(f)) {
            for (const it of f.items) {
              if (String(it.role ?? '').trim().toUpperCase() === 'TWIN_HOST') {
                const tier = String(it.tier ?? '').trim().toUpperCase();
                if (V2_EDGE_TIERS.has(tier)) tiers.add(tier);
              }
            }
          }
          return tiers;
        });
        pushJaccardItem(items, field.id, field.type, res, 'Jaccard on tiers of edge TWIN_HOST units');
      } else if (field.id === 'models' && isV2) {
        const fnRes = computePairSetJaccard(paired, (e) =>
          new Set(Array.isArray(e.derived?.edge_functions) ? e.derived.edge_functions.map(String) : [])
        );
        pushJaccardItem(items, field.id, field.type, fnRes, 'Jaccard on edge_functions of deployed models');

        const famRes = computePairSetJaccard(paired, (e) =>
          new Set(Array.isArray(e.derived?.edge_model_families) ? e.derived.edge_model_families.map(String) : [])
        );
        pushJaccardItem(items, 'edge_model_families', 'multi_choice', famRes, 'Jaccard on edge_model_families of deployed models');

        const accPairs: Array<{ raterA: string; raterB: string }> = [];
        const optAccPairs: Array<{ raterA: string; raterB: string }> = [];
        for (const p of paired) {
          if (!isCodebookAtLeast220(p.ai.codebookVersion) || !isCodebookAtLeast220(p.human.codebookVersion)) continue;
          const accAi = p.ai.derived?.accuracy_on_edge_level;
          const accHu = p.human.derived?.accuracy_on_edge_level;
          if (accAi !== undefined && accAi !== null && accHu !== undefined && accHu !== null) {
            accPairs.push({ raterA: String(accAi), raterB: String(accHu) });
          }
          const optAi = p.ai.derived?.accuracy_off_target_after_optimisation;
          const optHu = p.human.derived?.accuracy_off_target_after_optimisation;
          if (optAi !== undefined && optHu !== undefined) {
            optAccPairs.push({ raterA: String(optAi), raterB: String(optHu) });
          }
        }
        pushKappaItem(items, 'accuracy_on_edge_level', 'single_choice', computeCohenKappaCategorical(accPairs), "Cohen's kappa on derived accuracy_on_edge_level");
        pushKappaItem(items, 'accuracy_off_target_after_optimisation', 'single_choice', computeCohenKappaCategorical(optAccPairs), "Cohen's kappa on derived accuracy_off_target_after_optimisation");
      } else if (field.id === 'physical_footprint' && isV2) {
        const pairs = paired.map((p) => ({
          raterA: String(p.ai.derived?.footprint_status ?? 'NR'),
          raterB: String(p.human.derived?.footprint_status ?? 'NR'),
        }));
        pushKappaItem(items, field.id, field.type, computeCohenKappaCategorical(pairs), "Cohen's kappa on derived footprint_status");
      } else if (field.id === 'protocols') {
        const res = computePairSetJaccard(paired, (entity) => {
          const f = entity.payload.fields['protocols'];
          const set = new Set<string>();
          if (f && isStage4FieldItemList(f)) {
            for (const it of f.items) {
              const name = String(it.name_verbatim ?? it.model_verbatim ?? '').trim().toLowerCase();
              const layer = String(it.layer ?? '').trim().toUpperCase();
              if (name || layer) set.add(`${name}|${layer}`);
            }
          }
          return set;
        });
        pushJaccardItem(items, field.id, field.type, res, 'Jaccard on (name_verbatim, layer) items');
      } else if (field.id === 'resource_budget') {
        const res = computePairSetJaccard(paired, (entity) => {
          const f = entity.payload.fields['resource_budget'];
          const set = new Set<string>();
          if (f && isStage4FieldItemList(f)) {
            for (const it of f.items) {
              const r = String(it.resource ?? '').trim().toLowerCase();
              const val = normalizeNumString(it.limit_value ?? it.value);
              const unit = normalizeUnit(String(it.unit ?? ''));
              if (r || val || unit) set.add(`${r}|${val}|${unit}`);
            }
          }
          return set;
        });
        pushJaccardItem(items, field.id, field.type, res, 'Jaccard on (resource, limit_value, unit) items');
      }
    }

    if (isV2) {
      appendV2DerivedAgreementRows(items, paired);
    }

    return generateAgreementReportCsv(items, excludedIncomplete);
  }
}

export const computeCodingAgreement = (
  deps: CodingAgreementDeps,
  p: string | readonly CodingRecordEntity[],
  r2?: readonly CodingRecordEntity[],
  res?: readonly FieldAgreementReportItem[]
): string => new CodingAgreementUseCases(deps).computeCodingAgreement(p, r2, res);

export const exportCodingAgreement = (deps: CodingAgreementDeps, projectId: string): string =>
  new CodingAgreementUseCases(deps).computeCodingAgreement(projectId);
