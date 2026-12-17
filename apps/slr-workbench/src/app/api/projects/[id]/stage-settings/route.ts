import {
  getEffectiveProjectStageSettings,
  initProjectStageSettings,
  listProjectStageSettingsHistory,
  updateProjectStageSettings,
} from '@/application/use-cases/stage-settings-use-cases';
import { getProjectStageModelProfiles } from '@/application/use-cases/model-profiles-use-cases';
import type { StageGroup, StageSettingsInput } from '@/domain/screening/types';
import { getDefaultContainer } from '@/infra/container';

export async function GET(
  _request: Request,
  props: { params: Promise<{ id: string }> }
): Promise<Response> {
  const { id: rawId } = await props.params;
  const container = await getDefaultContainer();
  const resolvedDefaultId = container.projects.listAll()[0]?.id ?? null;
  if (rawId === 'default' && !resolvedDefaultId) {
    return Response.json({
      stage1: null,
      stages24: null,
      stage4: null,
      stageProfiles: {},
      history1: [],
      history24: [],
      history4: [],
      hasProject: false,
    });
  }
  const projectId = rawId === 'default' ? resolvedDefaultId! : rawId;

  const s1Res = getEffectiveProjectStageSettings(container, projectId, 'STAGE_1');
  const s24Res = getEffectiveProjectStageSettings(container, projectId, 'STAGES_2_4');
  const s4Res = getEffectiveProjectStageSettings(container, projectId, 'STAGE_4');
  const history1 = listProjectStageSettingsHistory(container, projectId, 'STAGE_1');
  const history24 = listProjectStageSettingsHistory(container, projectId, 'STAGES_2_4');
  const history4 = listProjectStageSettingsHistory(container, projectId, 'STAGE_4');

  const stageProfiles = getProjectStageModelProfiles(container, projectId);

  const project = container.projects.findById(projectId);

  return Response.json({
    projectId,
    projectName: project?.name ?? null,
    stage1: s1Res.ok ? s1Res.value : null,
    stages24: s24Res.ok ? s24Res.value : null,
    stage4: s4Res.ok ? s4Res.value : null,
    stageProfiles,
    history1,
    history24,
    history4,
  });
}

export async function POST(
  request: Request,
  props: { params: Promise<{ id: string }> }
): Promise<Response> {
  try {
    const { id: rawId } = await props.params;
    const body = (await request.json().catch(() => ({}))) as {
      action?: string;
      stageGroup?: StageGroup;
      settings?: StageSettingsInput;
      changedBy?: string;
      changeReason?: string;
    };

    const container = await getDefaultContainer();
    const resolvedDefaultId = container.projects.listAll()[0]?.id ?? null;
    if (rawId === 'default' && !resolvedDefaultId) {
      return Response.json(
        { error: 'Create a project first before saving stage settings.' },
        { status: 400 }
      );
    }
    const projectId = rawId === 'default' ? resolvedDefaultId! : rawId;

    if (body.action === 'init') {
      const initRes = initProjectStageSettings(
        container,
        projectId,
        body.changedBy ?? 'researcher',
        body.changeReason ?? 'Researcher decision 22 Oct 2026'
      );
      return Response.json({ ok: true, stage1: initRes.stage1, stages24: initRes.stages24, stage4: initRes.stage4 });
    }

    if (!body.stageGroup || !body.settings) {
      return Response.json({ error: 'stageGroup and settings are required' }, { status: 400 });
    }

    const res = updateProjectStageSettings(
      container,
      projectId,
      body.stageGroup,
      body.settings,
      body.changedBy ?? 'researcher'
    );

    if (!res.ok) {
      return Response.json({ error: res.error }, { status: 400 });
    }

    return Response.json({ ok: true, settings: res.value });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return Response.json({ error: message }, { status: 500 });
  }
}
