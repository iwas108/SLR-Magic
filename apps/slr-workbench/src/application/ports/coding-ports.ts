import type {
  CoderType,
  CodingRecordEntity,
  CodingRole,
  ProtocolAmendmentEntity,
} from '@/domain/coding/types';

export interface CodingRepositoryPort {
  insertCodingRecord(
    projectId: string,
    record: CodingRecordEntity
  ): void;

  listByRecordId(
    projectId: string,
    recordId: string
  ): CodingRecordEntity[];

  getCurrentByRecordId(
    projectId: string,
    recordId: string,
    coderType?: CoderType,
    codingRole?: CodingRole
  ): CodingRecordEntity | null;

  listAllCurrent(
    projectId: string
  ): CodingRecordEntity[];

  listAll(
    projectId: string
  ): CodingRecordEntity[];

  countCurrentCodedRecords?(projectId: string): number;
  countSupersessionsByRecord?(projectId: string): ReadonlyMap<string, number>;

  supersedeRecord(
    projectId: string,
    oldRecordId: string,
    newRecord: CodingRecordEntity
  ): void;

  insertAmendment(
    projectId: string,
    amendment: ProtocolAmendmentEntity
  ): void;

  listAmendments(
    projectId: string
  ): ProtocolAmendmentEntity[];

  getAmendmentById(
    projectId: string,
    amendmentId: string
  ): ProtocolAmendmentEntity | null;

  updateAmendmentAffectedCount(
    projectId: string,
    amendmentId: string,
    count: number
  ): void;
}
