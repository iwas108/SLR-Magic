import {
  classifyV1Disagreement,
  drawAuditSample,
  drawIndependentCoreSample,
  drawStage2Pilot,
  exportIndependentCoreAgreementCsv,
  generateModelVsHumanCsv,
  getModelVsHumanReport,
  getValidationWorkbench,
  promoteAuditIncludeToHumanOverride,
  replaceIneligibleIndependentCoreDraws,
  submitSampleBlindDecision,
  supersedeIndependentCoreSample,
} from '@/application/use-cases/validation-use-cases';
import {
  applyRestoreBlindOverwrittenReviews,
  previewRestoreBlindOverwrittenReviews,
} from '@/application/use-cases/restore-blind-overwrites-use-case';
import { exportStage4PilotAgreementCsv } from '@/application/use-cases/coding-check-export-use-case';
import type { ExclusionCode } from '@/domain/screening/types';
import type { DomainErrorCode } from '@/domain/shared/result';
import { getDefaultContainer, type AppContainer } from '@/infra/container';
import { PostValidationActionSchema } from './validation-schemas';

export { PostValidationActionSchema };

function mapStatusCode(code: DomainErrorCode): number {
  if (code === 'NOT_FOUND') return 404;
  if (code === 'CONFLICT') return 409;
  if (code === 'UNAUTHORIZED') return 401;
  return 400;
}

export async function handleGetValidationWorkbench(
  projectId: string,
  request: Request,
  containerOverride?: AppContainer
): Promise<Response> {
  const url = new URL(request.url);
  const sampleId = url.searchParams.get('sampleId') ?? undefined;
  const runId = url.searchParams.get('runId') ?? undefined;
  const format = url.searchParams.get('format') ?? undefined;
  const codingAgreement = url.searchParams.get('codingAgreement') ?? undefined;
  const independentCoreAgreement = url.searchParams.get('independentCoreAgreement') ?? undefined;
  const container = containerOverride ?? (await getDefaultContainer());

  if (independentCoreAgreement === 'detail' || independentCoreAgreement === 'summary') {
    const exportRes = exportIndependentCoreAgreementCsv(
      container,
      projectId,
      independentCoreAgreement,
      sampleId
    );
    if (!exportRes.ok) {
      return Response.json({ error: exportRes.error }, { status: mapStatusCode(exportRes.code) });
    }
    const targetSample = sampleId
      ? container.validation.findSampleById(projectId, sampleId)
      : null;
    const isSuperseded = Boolean(targetSample?.supersededAt);
    const safeDecision = (targetSample?.supersededByDecision ?? 'archived')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '_');
    const suffix = independentCoreAgreement === 'summary' ? 'summary' : 'agreement';
    const filename = isSuperseded
      ? `stage4_independent_core_superseded_${safeDecision}_${suffix}.csv`
      : independentCoreAgreement === 'summary'
        ? 'stage4_independent_core_summary.csv'
        : 'stage4_independent_core_agreement.csv';
    return new Response(exportRes.value, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    });
  }

  if (codingAgreement === 'detail' || codingAgreement === 'summary') {
    const exportRes = exportStage4PilotAgreementCsv(container, projectId, codingAgreement);
    if (!exportRes.ok) {
      return Response.json({ error: exportRes.error }, { status: mapStatusCode(exportRes.code) });
    }
    const filename =
      codingAgreement === 'summary'
        ? 'stage4_pilot_agreement_summary.csv'
        : 'stage4_pilot_agreement.csv';
    return new Response(exportRes.value, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    });
  }

  if (runId) {
    const reportRes = getModelVsHumanReport(container, projectId, runId);
    if (!reportRes.ok) {
      return Response.json({ error: reportRes.error }, { status: mapStatusCode(reportRes.code) });
    }
    if (format === 'csv') {
      const csv = generateModelVsHumanCsv(reportRes.value);
      return new Response(csv, {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="model_vs_human_${runId}.csv"`,
        },
      });
    }
    return Response.json(reportRes.value);
  }

  const result = getValidationWorkbench(container, projectId, sampleId);
  if (!result.ok) {
    return Response.json(
      { error: result.error },
      { status: mapStatusCode(result.code) }
    );
  }
  return Response.json(result.value);
}

export async function handlePostValidationAction(
  projectId: string,
  request: Request,
  containerOverride?: AppContainer
): Promise<Response> {
  const raw: unknown = await request.json().catch(() => null);
  const parsed = PostValidationActionSchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json(
      {
        error:
          parsed.error.issues[0]?.message ??
          'Invalid validation action request body.',
      },
      { status: 400 }
    );
  }

  const container = containerOverride ?? await getDefaultContainer();
  const data = parsed.data;

  if (data.action === 'draw_sample') {
    const res = drawAuditSample(container, {
      projectId,
      sampleType: data.sampleType,
      stage: data.stage,
      targetSize: data.targetSize,
      seed: data.seed,
    });
    if (!res.ok) {
      return Response.json(
        { error: res.error },
        { status: mapStatusCode(res.code) }
      );
    }
    return Response.json(res.value, { status: 201 });
  }

  if (data.action === 'draw_stage2_pilot') {
    const res = drawStage2Pilot(container, projectId, {
      seed: data.seed,
      overrideReason: data.overrideReason,
    });
    if (!res.ok) {
      return Response.json(
        { error: res.error },
        { status: mapStatusCode(res.code) }
      );
    }
    return Response.json(res.value, { status: 201 });
  }

  if (data.action === 'draw_independent_core_sample') {
    const res = drawIndependentCoreSample(container, {
      projectId, seed: data.seed, targetSize: data.targetSize,
      excludedRecordIds: data.excludedRecordIds, excludedQueries: data.excludedQueries, allowRedraw: data.allowRedraw,
      poolScope: data.poolScope, confirmIncompletePool: data.confirmIncompletePool,
    });
    if (!res.ok) return Response.json({ error: res.error }, { status: mapStatusCode(res.code) });
    return Response.json(res.value, { status: 201 });
  }

  if (data.action === 'replace_ineligible_independent_core_draws') {
    const res = replaceIneligibleIndependentCoreDraws(container, projectId);
    if (!res.ok) return Response.json({ error: res.error }, { status: mapStatusCode(res.code) });
    return Response.json(res.value, { status: 200 });
  }

  if (data.action === 'supersede_independent_core_sample') {
    const res = supersedeIndependentCoreSample(container, {
      projectId,
      decisionId: data.decisionId,
      reason: data.reason,
      enablePreDrawLock: data.enablePreDrawLock,
    });
    if (!res.ok) return Response.json({ error: res.error }, { status: mapStatusCode(res.code) });
    return Response.json(res.value, { status: 200 });
  }

  if (data.action === 'restore_blind_overwritten_reviews') {
    const res = data.mode === 'dry_run'
      ? previewRestoreBlindOverwrittenReviews(container, projectId)
      : applyRestoreBlindOverwrittenReviews(container, projectId);
    if (!res.ok) return Response.json({ error: res.error }, { status: mapStatusCode(res.code) });
    return Response.json(res.value, { status: 200 });
  }

  if (data.action === 'submit_blind_decision') {
    const res = submitSampleBlindDecision(container, {
      projectId,
      sampleId: data.sampleId,
      recordId: data.recordId,
      decision: data.decision,
      exclusionCodes: (data.exclusionCodes ?? []) as readonly ExclusionCode[],
      rationale: data.rationale,
    });
    if (!res.ok) {
      return Response.json(
        { error: res.error },
        { status: mapStatusCode(res.code) }
      );
    }
    return Response.json({ decision: res.value });
  }

  if (data.action === 'promote_audit_false_negative') {
    const res = promoteAuditIncludeToHumanOverride(container, {
      projectId,
      recordId: data.recordId,
      sampleId: data.sampleId,
      stage: data.stage,
      rationale: data.rationale,
    });
    if (!res.ok) {
      return Response.json(
        { error: res.error },
        { status: mapStatusCode(res.code) }
      );
    }
    return Response.json({ decision: res.value });
  }

  if (data.action === 'seed_blind_coding_sample') {
    if (process.env.SLR_E2E !== '1') {
      return Response.json(
        { error: 'Seed actions are only permitted when SLR_E2E=1.' },
        { status: 403 }
      );
    }
    const { seedBlindCodingSampleHelper } = await import('@/test-support/seed-coding-sample-helper');
    const result = await seedBlindCodingSampleHelper(container, projectId, data);
    if (!result.ok) {
      return Response.json({ error: result.error }, { status: result.status });
    }
    return Response.json(
      { success: true, sampleId: result.sampleId, codedCount: result.codedCount },
      { status: 201 }
    );
  }

  const res = classifyV1Disagreement(container, {
    projectId,
    recordId: data.recordId,
    stage: data.stage,
    disagreementLabel: data.disagreementLabel,
    notes: data.notes,
  });
  if (!res.ok) {
    return Response.json(
      { error: res.error },
      { status: mapStatusCode(res.code) }
    );
  }
  return Response.json(res.value);
}
