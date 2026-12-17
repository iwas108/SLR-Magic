import type Database from 'better-sqlite3';
import { and, desc, eq, isNull, ne, or } from 'drizzle-orm';
import type { CodingRepositoryPort } from '@/application/ports/coding-ports';
import type {
  CoderType,
  CodingDerivedVariables,
  CodingRecordEntity,
  CodingRecordStatus,
  CodingRole,
  CodingValidationResult,
  ProtocolAmendmentEntity,
  Stage4Payload,
} from '@/domain/coding/types';
import type { DrizzleDb } from '../db/connection';
import { codingRecordsTable, protocolAmendmentsTable } from '../db/schema-coding';
import { countCurrentCodedRecordsQuery, countSupersessionsByRecordQuery } from './coding-count-queries';

function mapCodingRecordRow(
  row: typeof codingRecordsTable.$inferSelect
): CodingRecordEntity {
  return {
    id: row.id,
    projectId: row.projectId,
    recordId: row.recordId,
    protocolVersionId: row.protocolVersionId ?? null,
    coderType: row.coderType as CoderType,
    coderId: row.coderId,
    codebookVersion: row.codebookVersion,
    codebookSha256: row.codebookSha256,
    promptTemplateId: row.promptTemplateId,
    promptHash: row.promptHash,
    llmAuditLogId: row.llmAuditLogId,
    payload: JSON.parse(row.payloadJson) as Stage4Payload,
    validation: JSON.parse(row.validationJson) as CodingValidationResult,
    derived: JSON.parse(row.derivedJson) as CodingDerivedVariables,
    status: row.status as CodingRecordStatus,
    codingRole: (row.codingRole as CodingRole | null) ?? null,
    supersededBy: row.supersededBy,
    createdAt: row.createdAt,
  };
}

function mapAmendmentRow(
  row: typeof protocolAmendmentsTable.$inferSelect
): ProtocolAmendmentEntity {
  return {
    id: row.id,
    projectId: row.projectId,
    fromProtocolVersion: row.fromProtocolVersion,
    toProtocolVersion: row.toProtocolVersion,
    fieldId: row.fieldId,
    fromCode: row.fromCode,
    newCode: row.newCode,
    newLabel: row.newLabel,
    rationale: row.rationale,
    author: row.author,
    affectedRecordsCount: row.affectedRecordsCount,
    createdAt: row.createdAt,
  };
}

export class SqliteCodingRepository implements CodingRepositoryPort {
  constructor(
    private readonly db: DrizzleDb,
    private readonly sqlite: Database.Database
  ) {}

  insertCodingRecord(
    projectId: string,
    record: CodingRecordEntity
  ): void {
    this.db
      .insert(codingRecordsTable)
      .values({
        id: record.id,
        projectId,
        recordId: record.recordId,
        protocolVersionId: record.protocolVersionId ?? null,
        coderType: record.coderType,
        coderId: record.coderId,
        codebookVersion: record.codebookVersion,
        codebookSha256: record.codebookSha256,
        promptTemplateId: record.promptTemplateId,
        promptHash: record.promptHash,
        llmAuditLogId: record.llmAuditLogId,
        payloadJson: JSON.stringify(record.payload),
        validationJson: JSON.stringify(record.validation),
        derivedJson: JSON.stringify(record.derived),
        status: record.status,
        codingRole: record.codingRole ?? null,
        supersededBy: record.supersededBy,
        createdAt: record.createdAt,
      })
      .run();
  }

  listByRecordId(
    projectId: string,
    recordId: string
  ): CodingRecordEntity[] {
    return this.db
      .select()
      .from(codingRecordsTable)
      .where(
        and(
          eq(codingRecordsTable.projectId, projectId),
          eq(codingRecordsTable.recordId, recordId)
        )
      )
      .orderBy(desc(codingRecordsTable.createdAt))
      .all()
      .map(mapCodingRecordRow);
  }

  getCurrentByRecordId(
    projectId: string,
    recordId: string,
    coderType?: CoderType,
    codingRole?: CodingRole
  ): CodingRecordEntity | null {
    const roleFilter = codingRole === 'BLIND_CORE_CHECK'
      ? eq(codingRecordsTable.codingRole, 'BLIND_CORE_CHECK')
      : or(isNull(codingRecordsTable.codingRole), ne(codingRecordsTable.codingRole, 'BLIND_CORE_CHECK'));
    const rows = this.db
      .select()
      .from(codingRecordsTable)
      .where(
        and(
          eq(codingRecordsTable.projectId, projectId),
          eq(codingRecordsTable.recordId, recordId),
          isNull(codingRecordsTable.supersededBy),
          coderType ? eq(codingRecordsTable.coderType, coderType) : undefined,
          roleFilter
        )
      )
      .orderBy(desc(codingRecordsTable.createdAt))
      .all();
    if (rows.length === 0) return null;
    const records = rows.map(mapCodingRecordRow);
    if (coderType) return records[0] ?? null;
    const completeHuman = records.find(
      (r) =>
        (r.coderType === 'HUMAN' || r.coderType === 'CONSENSUS') &&
        r.status !== 'INCOMPLETE' &&
        r.status !== 'INVALID'
    );
    if (completeHuman) return completeHuman;
    const validAi = records.find(
      (r) =>
        r.coderType === 'AI' &&
        (r.status === 'VALID' || r.status === 'VALID_WITH_FLAGS')
    );
    if (validAi) return validAi;
    return records[0] ?? null;
  }

  listAllCurrent(
    projectId: string
  ): CodingRecordEntity[] {
    return this.db
      .select()
      .from(codingRecordsTable)
      .where(
        and(
          eq(codingRecordsTable.projectId, projectId),
          isNull(codingRecordsTable.supersededBy)
        )
      )
      .orderBy(desc(codingRecordsTable.createdAt))
      .all()
      .map(mapCodingRecordRow);
  }

  listAll(
    projectId: string
  ): CodingRecordEntity[] {
    return this.db
      .select()
      .from(codingRecordsTable)
      .where(eq(codingRecordsTable.projectId, projectId))
      .orderBy(desc(codingRecordsTable.createdAt))
      .all()
      .map(mapCodingRecordRow);
  }

  supersedeRecord(
    projectId: string,
    oldRecordId: string,
    newRecord: CodingRecordEntity
  ): void {
    const tx = this.sqlite.transaction(() => {
      this.db
        .insert(codingRecordsTable)
        .values({
          id: newRecord.id,
          projectId,
          recordId: newRecord.recordId,
          protocolVersionId: newRecord.protocolVersionId ?? null,
          coderType: newRecord.coderType,
          coderId: newRecord.coderId,
          codebookVersion: newRecord.codebookVersion,
          codebookSha256: newRecord.codebookSha256,
          promptTemplateId: newRecord.promptTemplateId,
          promptHash: newRecord.promptHash,
          llmAuditLogId: newRecord.llmAuditLogId,
          payloadJson: JSON.stringify(newRecord.payload),
          validationJson: JSON.stringify(newRecord.validation),
          derivedJson: JSON.stringify(newRecord.derived),
          status: newRecord.status,
          codingRole: newRecord.codingRole ?? null,
          supersededBy: null,
          createdAt: newRecord.createdAt,
        })
        .run();

      this.db
        .update(codingRecordsTable)
        .set({ supersededBy: newRecord.id })
        .where(
          and(
            eq(codingRecordsTable.projectId, projectId),
            eq(codingRecordsTable.id, oldRecordId)
          )
        )
        .run();
    });
    tx();
  }

  insertAmendment(
    projectId: string,
    amendment: ProtocolAmendmentEntity
  ): void {
    this.db
      .insert(protocolAmendmentsTable)
      .values({
        id: amendment.id,
        projectId,
        fromProtocolVersion: amendment.fromProtocolVersion,
        toProtocolVersion: amendment.toProtocolVersion,
        fieldId: amendment.fieldId,
        fromCode: amendment.fromCode,
        newCode: amendment.newCode,
        newLabel: amendment.newLabel,
        rationale: amendment.rationale,
        author: amendment.author ?? 'human',
        affectedRecordsCount: amendment.affectedRecordsCount,
        createdAt: amendment.createdAt,
      })
      .run();
  }

  listAmendments(projectId: string): ProtocolAmendmentEntity[] {
    return this.db.select().from(protocolAmendmentsTable).where(eq(protocolAmendmentsTable.projectId, projectId))
      .orderBy(desc(protocolAmendmentsTable.createdAt)).all().map(mapAmendmentRow);
  }

  getAmendmentById(projectId: string, amendmentId: string): ProtocolAmendmentEntity | null {
    const row = this.db.select().from(protocolAmendmentsTable)
      .where(and(eq(protocolAmendmentsTable.projectId, projectId), eq(protocolAmendmentsTable.id, amendmentId))).get();
    return row ? mapAmendmentRow(row) : null;
  }

  updateAmendmentAffectedCount(projectId: string, amendmentId: string, count: number): void {
    this.db.update(protocolAmendmentsTable).set({ affectedRecordsCount: count })
      .where(and(eq(protocolAmendmentsTable.projectId, projectId), eq(protocolAmendmentsTable.id, amendmentId))).run();
  }

  countCurrentCodedRecords(projectId: string): number {
    return countCurrentCodedRecordsQuery(this.sqlite, projectId);
  }

  countSupersessionsByRecord(projectId: string): ReadonlyMap<string, number> {
    return countSupersessionsByRecordQuery(this.sqlite, projectId);
  }
}
