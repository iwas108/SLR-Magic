import crypto from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import type {
  ProjectStageSettings,
  RunThinkingLevel,
  ServiceTier,
  StageGroup,
  StageSettingsInput,
} from '@/domain/screening/types';
import { generateUlid } from '@/domain/shared/ulid';
import type { DrizzleDb } from '../db/connection';
import { projectStageSettingsTable } from '../db/schema';

export function mapProjectStageSettingsRow(
  row: typeof projectStageSettingsTable.$inferSelect
): ProjectStageSettings {
  return {
    id: row.id,
    projectId: row.projectId,
    stageGroup: row.stageGroup as StageGroup,
    version: row.version,
    modelId: row.modelId,
    serviceTier: row.serviceTier as ServiceTier,
    thinkingLevel: row.thinkingLevel as RunThinkingLevel,
    maxOutputTokens: row.maxOutputTokens,
    stream: row.stream ?? false,
    changedBy: row.changedBy,
    changeReason: row.changeReason ?? null,
    createdAt: row.createdAt,
  };
}

export class ProjectStageSettingsRepository {
  constructor(private readonly db: DrizzleDb) {}

  getLatest(projectId: string, stageGroup: StageGroup): ProjectStageSettings | null {
    const row = this.db
      .select()
      .from(projectStageSettingsTable)
      .where(
        and(
          eq(projectStageSettingsTable.projectId, projectId),
          eq(projectStageSettingsTable.stageGroup, stageGroup)
        )
      )
      .orderBy(desc(projectStageSettingsTable.version))
      .limit(1)
      .get();
    return row ? mapProjectStageSettingsRow(row) : null;
  }

  listVersions(projectId: string, stageGroup: StageGroup): ProjectStageSettings[] {
    const rows = this.db
      .select()
      .from(projectStageSettingsTable)
      .where(
        and(
          eq(projectStageSettingsTable.projectId, projectId),
          eq(projectStageSettingsTable.stageGroup, stageGroup)
        )
      )
      .orderBy(desc(projectStageSettingsTable.version))
      .all();
    return rows.map(mapProjectStageSettingsRow);
  }

  save(
    projectId: string,
    stageGroup: StageGroup,
    input: StageSettingsInput,
    changedBy = 'researcher'
  ): ProjectStageSettings {
    const latest = this.getLatest(projectId, stageGroup);
    const newVersion = (latest?.version ?? 0) + 1;
    const id = generateUlid(Date.now(), crypto.randomBytes(10));
    const nowIso = new Date().toISOString();

    this.db
      .insert(projectStageSettingsTable)
      .values({
        id,
        projectId,
        stageGroup,
        version: newVersion,
        modelId: input.modelId,
        serviceTier: input.serviceTier,
        thinkingLevel: input.thinkingLevel,
        maxOutputTokens: input.maxOutputTokens,
        stream: input.stream ?? (stageGroup === 'STAGE_4'),
        changedBy,
        changeReason: input.changeReason ?? null,
        createdAt: nowIso,
      })
      .run();

    return {
      id,
      projectId,
      stageGroup,
      version: newVersion,
      modelId: input.modelId,
      serviceTier: input.serviceTier,
      thinkingLevel: input.thinkingLevel,
      maxOutputTokens: input.maxOutputTokens,
      stream: input.stream ?? (stageGroup === 'STAGE_4'),
      changedBy,
      changeReason: input.changeReason ?? null,
      createdAt: nowIso,
    };
  }
}
