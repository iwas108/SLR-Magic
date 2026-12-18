import type {
  HumanDecision,
  PortablePaperRecordV2,
  ProtocolAmendment,
  ProtocolDefinition,
} from '@slr-magic/contracts';
import type { AppSettingsRepositoryPort, ProjectRepositoryPort } from '@/application/ports';
import type { ProtocolAmendmentEntity } from '@/domain/coding/types';
import type { CanonicalRecord } from '@/domain/identification/types';
import { convertIdeCodebookToContractsCodebook } from '@/domain/protocol/contracts-codebook-adapter';
import { parseQaRubricFromStage3Prompt } from '@/domain/protocol/qa-rubric-policy';
import type {
  EligibilityCriterion,
  ProtocolVersion,
} from '@/domain/protocol/protocol-version';
import { getProjectWorkflowConfig } from './project-workflow-use-cases';

export function resolveWorkflowRqs(
  deps: { readonly projects: ProjectRepositoryPort; readonly appSettings: AppSettingsRepositoryPort },
  projectId: string,
): Array<{ readonly id: string; readonly question: string }> {
  const cfg = getProjectWorkflowConfig(deps, projectId);
  if (!cfg.ok) return [];
  return cfg.value.researchQuestions
    .filter((rq) => rq.text.trim().length > 0)
    .map((rq) => ({ id: rq.id, question: rq.text }));
}

export function toProtocolDefinition(
  p: ProtocolVersion,
  domainContext: string,
  workflowRqs?: ReadonlyArray<{ readonly id: string; readonly question: string }>,
): ProtocolDefinition {
  const status = p.status === 'FROZEN' ? 'FROZEN' : 'DRAFT';
  const rawCriteria = p.criteria ?? [];
  const rawRules = p.consistencyRules ?? [];
  const rqs =
    workflowRqs && workflowRqs.length > 0
      ? [...workflowRqs]
      : [{ id: 'RQ1', question: 'Primary systematic review research question' }];
  const isInclusionCriterion = (c: EligibilityCriterion): boolean =>
    !c.excludeIf.trim() || c.excludeIf.trim().startsWith('Exclude if not:');
  const incl = rawCriteria
    .filter(isInclusionCriterion)
    .map((c) => ({ id: c.code, text: c.title }));
  const excl = rawCriteria
    .filter((c) => !isInclusionCriterion(c))
    .map((c) => ({ id: c.code, text: c.excludeIf }));
  const qaRubric = parseQaRubricFromStage3Prompt(
    `${p.prompts?.stage3?.systemPrompt ?? ''}\n${p.prompts?.stage3?.userPrompt ?? ''}`,
  );

  return {
    id: p.id,
    projectId: p.projectId,
    version: p.semver || `v${p.versionNumber}`,
    status,
    domainContext,
    researchQuestions: rqs,
    inclusionCriteria:
      incl.length > 0 ? incl : [{ id: 'IC1', text: 'Meets protocol scope' }],
    exclusionCriteria:
      excl.length > 0 ? excl : [{ id: 'EC1', text: 'Outside protocol scope' }],
    codebook: convertIdeCodebookToContractsCodebook(p.codebook),
    consistencyRules: [...rawRules],
    ...(qaRubric.length > 0
      ? {
          qaRubric: qaRubric.map(({ options, ...rest }) => ({
            ...rest,
            ...(options ? { options: [...options] } : {}),
          })),
        }
      : {}),
    qaThresholds: p.qaThresholds,
    vizTemplateYaml: p.vizTemplateYaml ?? null,
    frozenAt: p.frozenAt ?? null,
    frozenHash: p.contentSha256 || null,
  };
}

export function toContractAmendment(a: ProtocolAmendmentEntity): ProtocolAmendment {
  return {
    id: a.id,
    projectId: a.projectId,
    protocolVersionId: a.toProtocolVersion,
    fieldPath: a.fieldId,
    previousValue: a.fromCode,
    newValue: a.newCode,
    rationale: a.rationale,
    author: a.author ?? 'human',
    createdAt: a.createdAt,
  };
}

export function mergeStageQualityIfEmpty(
  primary: HumanDecision | undefined,
  stage3Fallback: HumanDecision | undefined,
): HumanDecision | undefined {
  if (!primary) return undefined;
  if (
    Object.keys(primary.quality).length === 0 &&
    stage3Fallback &&
    Object.keys(stage3Fallback.quality).length > 0
  ) {
    return { ...primary, quality: { ...stage3Fallback.quality } };
  }
  return primary;
}

function resolveFullTextExclusionReason(decision: HumanDecision | undefined): string {
  if (!decision || decision.decision.trim().toUpperCase() !== 'EXCLUDE') {
    return 'Pending human verification';
  }
  const extCode = decision.extracted._exclusionCode;
  if (typeof extCode === 'string' && extCode.trim()) return extCode.trim();
  const bracketMatch = decision.rationale.match(/^\[([A-Za-z0-9_-]+)\]/);
  if (bracketMatch?.[1]) return bracketMatch[1];
  return 'Excluded at eligibility';
}

export function buildConservedPrismaCounts(input: {
  readonly rawRecords: readonly CanonicalRecord[];
  readonly stage: number;
  readonly stage1Decisions: readonly HumanDecision[];
  readonly activeStageDecisions: readonly HumanDecision[];
}): Record<string, number> {
  const total = input.rawRecords.length;
  const activeMap = new Map(input.activeStageDecisions.map((d) => [d.paperId, d]));
  const includedIds = new Set(
    input.rawRecords
      .filter((r) => activeMap.get(r.id)?.decision.trim().toUpperCase() === 'INCLUDE')
      .map((r) => r.id),
  );

  const counts: Record<string, number> = {
    identifiedDatabases: total,
    identifiedRegisters: 0,
    identifiedOtherMethods: 0,
    duplicatesRemoved: 0,
    automationIneligible: 0,
    otherRemovedBeforeScreening: 0,
    recordsScreened: total,
    recordsExcludedTitleAbstract: 0,
    reportsSoughtForRetrieval: 0,
    reportsNotRetrieved: 0,
    reportsAssessedForEligibility: 0,
    studiesIncludedInReview: includedIds.size,
    snowballingAdded: 0,
  };

  if (input.stage <= 1) {
    counts.recordsExcludedTitleAbstract = total - includedIds.size;
    counts.reportsSoughtForRetrieval = includedIds.size;
    counts.reportsAssessedForEligibility = includedIds.size;
    return counts;
  }

  const stage1Map = new Map(input.stage1Decisions.map((d) => [d.paperId, d]));
  const stage1ExcludedIds = new Set(
    input.rawRecords
      .filter(
        (r) =>
          stage1Map.get(r.id)?.decision.trim().toUpperCase() === 'EXCLUDE' &&
          !includedIds.has(r.id),
      )
      .map((r) => r.id),
  );

  counts.recordsExcludedTitleAbstract = stage1ExcludedIds.size;
  counts.reportsSoughtForRetrieval = total - stage1ExcludedIds.size;
  counts.reportsAssessedForEligibility = counts.reportsSoughtForRetrieval;

  for (const r of input.rawRecords) {
    if (stage1ExcludedIds.has(r.id) || includedIds.has(r.id)) continue;
    const key = `reportsExcluded:${resolveFullTextExclusionReason(activeMap.get(r.id))}`;
    const prev = counts[key];
    counts[key] = (prev !== undefined ? prev : 0) + 1;
  }

  return counts;
}

export function toPortableRecord(
  record: CanonicalRecord,
  decision?: HumanDecision,
): PortablePaperRecordV2 {
  const yearVal =
    typeof record.year === 'number' && Number.isFinite(record.year) ? record.year : null;
  const venueVal = record.venue?.trim() ? record.venue : null;
  return {
    id: record.id,
    canonicalDoi: record.doi ?? null,
    title: record.title,
    authors: record.authors
      ? record.authors
          .split(/;|\s+and\s+/i)
          .map((a: string) => a.trim())
          .filter(Boolean)
      : [],
    year: yearVal,
    venue: venueVal,
    provenanceBadge: decision ? decision.provenanceBadge : 'PENDING',
    finalDecision: decision ? decision.decision : 'MAYBE',
    finalStage: decision ? decision.stage : 1,
    extracted: decision ? { ...decision.extracted } : {},
    quality: decision ? { ...decision.quality } : {},
    ...(decision?.verifiedQuotes?.length ? { verifiedQuotes: [...decision.verifiedQuotes] } : {}),
    ...(decision?.rationale ? { rationale: decision.rationale } : {}),
  };
}

export function mapContractCriteriaToEligibility(
  proto: ProtocolDefinition,
): EligibilityCriterion[] {
  const seenCodes = new Set<string>();
  const criteria: EligibilityCriterion[] = [];

  const nextUniqueCode = (raw: string, prefix: string, idx: number): string => {
    const base = raw.trim() ? raw.trim() : `${prefix}${idx + 1}`;
    let candidate = base;
    let suffix = 1;
    while (seenCodes.has(candidate)) {
      candidate = `${base}_${suffix}`;
      suffix += 1;
    }
    seenCodes.add(candidate);
    return candidate;
  };

  proto.inclusionCriteria.forEach((c, idx) => {
    criteria.push({
      code: nextUniqueCode(c.id, 'IC', idx),
      stage: 'STAGE_1_2_BOTH',
      title: c.text,
      excludeIf: `Exclude if not: ${c.text}`,
    });
  });

  proto.exclusionCriteria.forEach((c, idx) => {
    criteria.push({
      code: nextUniqueCode(c.id, 'EC', idx),
      stage: 'STAGE_1_2_BOTH',
      title: c.text,
      excludeIf: c.text,
    });
  });

  return criteria;
}
