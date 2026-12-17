import type Database from 'better-sqlite3';
import { and, asc, desc, eq } from 'drizzle-orm';
import type { ValidationRepositoryPort } from '@/application/ports';
import type {
  SampleMemberRecord,
  SamplePoolScope,
  SampleRecord,
  SampleStage,
  SampleType,
} from '@/domain/validation/types';
import type { DrizzleDb } from '../db/connection';
import { sampleMembersTable, samplesTable } from '../db/schema';

function mapSampleRow(row: typeof samplesTable.$inferSelect): SampleRecord {
  return {
    id: row.id,
    projectId: row.projectId,
    sampleType: row.sampleType as SampleType,
    stage: row.stage as SampleStage,
    seed: row.seed,
    targetSize: row.targetSize,
    populationSize: row.populationSize,
    poolScope: (row.poolScope as SamplePoolScope | null) ?? null,
    poolFrozenAt: row.poolFrozenAt ?? null,
    supersededAt: row.supersededAt ?? null,
    supersededReason: row.supersededReason ?? null,
    supersededByDecision: row.supersededByDecision ?? null,
    createdAt: row.createdAt,
  };
}

function mapSampleMemberRow(
  row: typeof sampleMembersTable.$inferSelect
): SampleMemberRecord {
  return {
    id: row.id,
    projectId: row.projectId,
    sampleId: row.sampleId,
    recordId: row.recordId,
    sampleOrder: row.sampleOrder,
    createdAt: row.createdAt,
  };
}

export class SqliteValidationRepository implements ValidationRepositoryPort {
  constructor(
    private readonly db: DrizzleDb,
    private readonly sqlite: Database.Database
  ) {}

  listSamples(projectId: string): SampleRecord[] {
    return this.db
      .select()
      .from(samplesTable)
      .where(eq(samplesTable.projectId, projectId))
      .orderBy(desc(samplesTable.createdAt))
      .all()
      .map(mapSampleRow);
  }

  findSampleById(projectId: string, sampleId: string): SampleRecord | null {
    const row = this.db
      .select()
      .from(samplesTable)
      .where(
        and(
          eq(samplesTable.projectId, projectId),
          eq(samplesTable.id, sampleId)
        )
      )
      .get();
    return row ? mapSampleRow(row) : null;
  }

  insertSampleWithMembers(
    projectId: string,
    sample: SampleRecord,
    members: readonly SampleMemberRecord[]
  ): void {
    const tx = this.sqlite.transaction(() => {
      this.db
        .insert(samplesTable)
        .values({
          id: sample.id,
          projectId,
          sampleType: sample.sampleType,
          stage: sample.stage,
          seed: sample.seed,
          targetSize: sample.targetSize,
          populationSize: sample.populationSize,
          poolScope: sample.poolScope ?? null,
          poolFrozenAt: sample.poolFrozenAt ?? null,
          supersededAt: sample.supersededAt ?? null,
          supersededReason: sample.supersededReason ?? null,
          supersededByDecision: sample.supersededByDecision ?? null,
          createdAt: sample.createdAt,
        })
        .run();

      for (const member of members) {
        this.db
          .insert(sampleMembersTable)
          .values({
            id: member.id,
            projectId,
            sampleId: sample.id,
            recordId: member.recordId,
            sampleOrder: member.sampleOrder,
            createdAt: member.createdAt,
          })
          .run();
      }
    });
    tx();
  }

  appendSampleMembers(
    projectId: string,
    sampleId: string,
    members: readonly SampleMemberRecord[]
  ): void {
    if (members.length === 0) return;
    const tx = this.sqlite.transaction(() => {
      for (const member of members) {
        this.db
          .insert(sampleMembersTable)
          .values({
            id: member.id,
            projectId,
            sampleId,
            recordId: member.recordId,
            sampleOrder: member.sampleOrder,
            createdAt: member.createdAt,
          })
          .run();
      }
    });
    tx();
  }

  listSampleMembers(
    projectId: string,
    sampleId: string
  ): SampleMemberRecord[] {
    return this.db
      .select()
      .from(sampleMembersTable)
      .where(
        and(
          eq(sampleMembersTable.projectId, projectId),
          eq(sampleMembersTable.sampleId, sampleId)
        )
      )
      .orderBy(asc(sampleMembersTable.sampleOrder))
      .all()
      .map(mapSampleMemberRow);
  }

  countDuplicatePromotions(
    projectId: string,
    sampleId?: string | null
  ): number {
    if (sampleId) {
      const row = this.sqlite
        .prepare(
          `SELECT COALESCE(SUM(cnt - 1), 0) AS duplicate_count
           FROM (
             SELECT sm.sample_id, sm.record_id, COUNT(hd.id) AS cnt
             FROM sample_members sm
             JOIN samples s ON s.project_id = sm.project_id AND s.id = sm.sample_id
             JOIN human_decisions hd ON hd.project_id = sm.project_id
               AND hd.record_id = sm.record_id
               AND hd.stage = s.stage
               AND hd.mode = 'STANDARD'
               AND hd.decision = 'INCLUDE'
               AND (hd.sample_id IS NULL OR hd.sample_id = sm.sample_id)
             WHERE sm.project_id = ? AND sm.sample_id = ?
             GROUP BY sm.sample_id, sm.record_id
             HAVING COUNT(hd.id) > 1
           )`
        )
        .get(projectId, sampleId) as { duplicate_count: number } | undefined;
      return row?.duplicate_count ?? 0;
    }

    const row = this.sqlite
      .prepare(
        `SELECT COALESCE(SUM(cnt - 1), 0) AS duplicate_count
         FROM (
           SELECT sm.sample_id, sm.record_id, COUNT(hd.id) AS cnt
           FROM sample_members sm
           JOIN samples s ON s.project_id = sm.project_id AND s.id = sm.sample_id
           JOIN human_decisions hd ON hd.project_id = sm.project_id
             AND hd.record_id = sm.record_id
             AND hd.stage = s.stage
             AND hd.mode = 'STANDARD'
             AND hd.decision = 'INCLUDE'
             AND (hd.sample_id IS NULL OR hd.sample_id = sm.sample_id)
           WHERE sm.project_id = ?
           GROUP BY sm.sample_id, sm.record_id
           HAVING COUNT(hd.id) > 1
         )`
      )
      .get(projectId) as { duplicate_count: number } | undefined;
    return row?.duplicate_count ?? 0;
  }

  markSampleSuperseded(
    projectId: string,
    sampleId: string,
    params: {
      readonly supersededAt: string;
      readonly supersededReason: string;
      readonly supersededByDecision: string;
    }
  ): void {
    this.db
      .update(samplesTable)
      .set({
        supersededAt: params.supersededAt,
        supersededReason: params.supersededReason,
        supersededByDecision: params.supersededByDecision,
      })
      .where(
        and(
          eq(samplesTable.projectId, projectId),
          eq(samplesTable.id, sampleId)
        )
      )
      .run();
  }

  removeMemberFromSample(
    projectId: string,
    sampleId: string,
    recordId: string
  ): void {
    const tx = this.sqlite.transaction(() => {
      this.sqlite
        .prepare(
          'DELETE FROM sample_members WHERE project_id = ? AND sample_id = ? AND record_id = ?'
        )
        .run(projectId, sampleId, recordId);
      this.sqlite
        .prepare(
          'UPDATE samples SET target_size = (SELECT COUNT(*) FROM sample_members WHERE project_id = ? AND sample_id = ?) WHERE project_id = ? AND id = ?'
        )
        .run(projectId, sampleId, projectId, sampleId);
    });
    tx();
  }
}
