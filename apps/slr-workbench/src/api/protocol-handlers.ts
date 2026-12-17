import { getDefaultContainer } from '@/infra/container';
import type { DomainErrorCode } from '@/domain/shared/result';
import type { Codebook } from '@/domain/protocol/codebook-types';
import {
  createDraftFromDocs,
  createDraftFromParent,
  diffProjectProtocolVersions,
  exportProtocolPackage,
  freezeProtocol,
  listProtocolVersions,
  type ProtocolExportFormat,
  seedProtocolFromDocs,
  updateProtocolDraft,
} from '@/application/use-cases/protocol-use-cases';
import {
  createCustomProtocol,
  createProtocolFromStarterTemplate,
} from '@/application/use-cases/custom-protocol-use-cases';
import { getProjectWorkflowConfig } from '@/application/use-cases/project-workflow-use-cases';
import {
  ExportFormatSchema,
  PatchProtocolSchema,
  PostProtocolSchema,
} from './protocol-schemas';

function mapStatusCode(code: DomainErrorCode): number {
  if (code === 'NOT_FOUND') return 404;
  if (code === 'CONFLICT') return 409;
  if (code === 'UNAUTHORIZED') return 401;
  return 400;
}

function handleError(err: unknown): Response {
  const message = err instanceof Error ? err.message : String(err);
  return Response.json({ error: message }, { status: 500 });
}

export async function handleListProtocols(
  projectId: string
): Promise<Response> {
  try {
    const container = await getDefaultContainer();
    const result = listProtocolVersions(container, projectId);
    if (!result.ok) {
      return Response.json(
        { error: result.error },
        { status: mapStatusCode(result.code) }
      );
    }
    return Response.json(result.value);
  } catch (err: unknown) {
    return handleError(err);
  }
}

export async function handlePostProtocol(
  projectId: string,
  request: Request
): Promise<Response> {
  try {
    const raw: unknown = await request.json().catch(() => null);
    const parsed = PostProtocolSchema.safeParse(raw);
    if (!parsed.success) {
      return Response.json(
        { error: 'Invalid protocol request body.' },
        { status: 400 }
      );
    }

    const container = await getDefaultContainer();
    if (parsed.data.action === 'seed_from_docs') {
      const result = seedProtocolFromDocs(container, projectId);
      if (!result.ok) {
        return Response.json(
          { error: result.error },
          { status: mapStatusCode(result.code) }
        );
      }
      return Response.json({ version: result.value }, { status: 201 });
    }
    if (parsed.data.action === 'create_custom') {
      const result = createCustomProtocol(container, projectId, {
        semver: parsed.data.semver,
        codebookDefinition: parsed.data.codebookDefinition as never,
        codebookId: parsed.data.codebookId,
        unitOfAnalysis: parsed.data.unitOfAnalysis,
        criteria: parsed.data.criteria,
        changeNote: parsed.data.changeNote,
      });
      if (!result.ok) {
        return Response.json({ error: result.error }, { status: mapStatusCode(result.code) });
      }
      return Response.json({ version: result.value }, { status: 201 });
    }
    if (parsed.data.action === 'create_from_template') {
      const wfRes = getProjectWorkflowConfig(container, projectId);
      const wf = wfRes.ok ? wfRes.value : null;
      const result = createProtocolFromStarterTemplate(container, projectId, {
        templateId: parsed.data.templateId,
        semver: parsed.data.semver,
        changeNote: parsed.data.changeNote,
        domainContext: parsed.data.domainContext ?? wf?.domainContext,
        researchQuestions: parsed.data.researchQuestions ?? wf?.researchQuestions,
      });
      if (!result.ok) {
        return Response.json({ error: result.error }, { status: mapStatusCode(result.code) });
      }
      return Response.json({ version: result.value }, { status: 201 });
    }

    const source = parsed.data.source ?? 'docs';
    const result = source === 'parent'
      ? createDraftFromParent(
          container,
          projectId,
          parsed.data.parentVersionId,
          {
            bumpKind: parsed.data.bumpKind,
            changeNote: parsed.data.changeNote,
          }
        )
      : createDraftFromDocs(
          container,
          projectId,
          parsed.data.parentVersionId,
          {
            bumpKind: parsed.data.bumpKind,
            changeNote: parsed.data.changeNote,
          }
        );
    if (!result.ok) {
      return Response.json(
        { error: result.error },
        { status: mapStatusCode(result.code) }
      );
    }
    return Response.json({ version: result.value }, { status: 201 });
  } catch (err: unknown) {
    return handleError(err);
  }
}

export async function handlePatchProtocolVersion(
  projectId: string,
  versionId: string,
  request: Request
): Promise<Response> {
  try {
    const raw: unknown = await request.json().catch(() => null);
    const parsed = PatchProtocolSchema.safeParse(raw);
    if (!parsed.success) {
      return Response.json(
        { error: 'Invalid protocol update request body.' },
        { status: 400 }
      );
    }

    const container = await getDefaultContainer();
    if (parsed.data.action === 'freeze') {
      const result = freezeProtocol(container, projectId, versionId);
      if (!result.ok) {
        return Response.json(
          { error: result.error },
          { status: mapStatusCode(result.code) }
        );
      }
      return Response.json({ version: result.value });
    }

    const result = updateProtocolDraft(container, projectId, versionId, {
      semver: parsed.data.semver,
      criteria: parsed.data.criteria,
      prompts: parsed.data.prompts,
      qaThresholds: parsed.data.qaThresholds,
      codebook: parsed.data.codebook as unknown as Codebook | undefined,
      consistencyRules: parsed.data.consistencyRules as never,
      changeNote: parsed.data.changeNote,
    });
    if (!result.ok) {
      return Response.json(
        { error: result.error },
        { status: mapStatusCode(result.code) }
      );
    }
    return Response.json({ version: result.value });
  } catch (err: unknown) {
    return handleError(err);
  }
}

export async function handleDiffProtocols(
  projectId: string,
  request: Request
): Promise<Response> {
  try {
    const url = new URL(request.url);
    const baseId = url.searchParams.get('baseId') ?? '';
    const targetId = url.searchParams.get('targetId') ?? '';
    if (!baseId || !targetId) {
      return Response.json(
        { error: 'Both baseId and targetId query parameters are required.' },
        { status: 400 }
      );
    }

    const container = await getDefaultContainer();
    const result = diffProjectProtocolVersions(
      container,
      projectId,
      baseId,
      targetId
    );
    if (!result.ok) {
      return Response.json(
        { error: result.error },
        { status: mapStatusCode(result.code) }
      );
    }
    return Response.json({ diff: result.value });
  } catch (err: unknown) {
    return handleError(err);
  }
}

export async function handleExportProtocol(
  projectId: string,
  versionId: string,
  request: Request
): Promise<Response> {
  try {
    const url = new URL(request.url);
    const rawFormat = url.searchParams.get('format') ?? 'json';
    const parsedFormat = ExportFormatSchema.safeParse(rawFormat);
    const format: ProtocolExportFormat = parsedFormat.success
      ? parsedFormat.data
      : 'json';

    const container = await getDefaultContainer();
    const result = exportProtocolPackage(container, projectId, versionId, format);
    if (!result.ok) {
      return Response.json(
        { error: result.error },
        { status: mapStatusCode(result.code) }
      );
    }

    return new Response(result.value.content, {
      status: 200,
      headers: {
        'Content-Type': result.value.contentType,
        'Content-Disposition': `attachment; filename="${result.value.filename}"`,
      },
    });
  } catch (err: unknown) {
    return handleError(err);
  }
}
