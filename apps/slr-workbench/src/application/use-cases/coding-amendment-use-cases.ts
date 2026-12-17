import type {
  AuditEventRepositoryPort,
  ClockPort,
  FulltextRepositoryPort,
  IdentificationRepositoryPort,
  ProtocolRepositoryPort,
  ScreeningRepositoryPort,
} from '@/application/ports';
import type { CodingRepositoryPort } from '@/application/ports/coding-ports';
import { loadCodingOfRecordDataset } from './coding-record-dataset';
import type { FieldAgreementReportItem } from '@/domain/coding/agreement';
import { deriveCodingVariables } from '@/domain/coding/derive';
import { evaluateCodingPayload } from '@/domain/coding/evaluate';
import { generateCodingLongCsv, generateCodingWideCsv, generateEvidenceSupplementCsv, type CodingExportPaperRecord } from '@/domain/coding/exports';
import { isBlindCoreCodingRole, type CodingRecordEntity, type ProtocolAmendmentEntity, type Stage4FieldSingleChoice, type Stage4Payload } from '@/domain/coding/types';
import type { CodebookDef } from '@/domain/coding/validate';
import { createAmendedDraftProtocolVersion } from '@/domain/protocol/protocol-lifecycle';
import { generateUlid } from '@/domain/shared/ulid';
import { CodingAgreementUseCases } from './coding-agreement-use-cases';
import type { BlindLockDeps } from './independent-core-blindness';

function nextId(deps: { clock: ClockPort }): string {
  return generateUlid(deps.clock.nowMs(), deps.clock.randomBytes(10));
}

export interface CodingAmendmentDeps {
  readonly clock: ClockPort;
  readonly protocols: ProtocolRepositoryPort;
  readonly identification: IdentificationRepositoryPort;
  readonly coding: CodingRepositoryPort;
  readonly auditEvents: AuditEventRepositoryPort;
  readonly screening: ScreeningRepositoryPort;
  readonly fulltexts: FulltextRepositoryPort;
}

export type CodingAmendmentDepsWithLock = CodingAmendmentDeps & Partial<BlindLockDeps>;

export interface AmendCodebookParams {
  readonly projectId: string;
  readonly fromProtocolVersion: string;
  readonly toProtocolVersion: string;
  readonly fieldId: string;
  readonly fromCode: string;
  readonly newCode: string;
  readonly newLabel: string;
  readonly rationale: string;
  readonly author?: string;
  readonly matchOtherTexts?: readonly string[];
}

export class CodingAmendmentUseCases {
  constructor(private readonly deps: CodingAmendmentDepsWithLock) {}

  amendCodebook(params: AmendCodebookParams): { readonly amendment: ProtocolAmendmentEntity; readonly affectedCount: number; readonly affectedRecordsCount: number } {
    const nowIso = this.deps.clock.nowIso();
    const protocols = this.deps.protocols.listByProject(params.projectId);
    const parentProto = protocols.find((p) => p.semver === params.fromProtocolVersion) ??
      protocols.find((p) => p.status === 'FROZEN') ?? protocols[0];
    let createdProtocolVersionId: string | null = null;
    let nextSemver = params.toProtocolVersion;
    let activeCodebook = parentProto?.codebook;

    if (parentProto) {
      const currentCodebook = parentProto.codebook;
      const updatedFields = currentCodebook.fields.map((f) => {
        if (f.id !== params.fieldId) return f;
        const existingCodes = f.codes ?? [];
        if (existingCodes.some((c) => c.code === params.newCode)) return f;
        return { ...f, codes: [...existingCodes, { code: params.newCode, label: params.newLabel, definition: params.newLabel }] };
      });
      const updatedCodebook = { ...currentCodebook, fields: updatedFields };
      activeCodebook = updatedCodebook;
      const nextVersionNumber = parentProto.versionNumber + 1;
      const amendedResult = createAmendedDraftProtocolVersion(parentProto, {
        id: nextId(this.deps),
        nextVersionNumber,
        changeNote: `${params.rationale} (codebook amendment: added ${params.newCode} to ${params.fieldId})`,
        createdAt: nowIso,
        codebook: updatedCodebook,
      });
      if (amendedResult.ok) {
        this.deps.protocols.insert(params.projectId, amendedResult.value);
        createdProtocolVersionId = amendedResult.value.id;
        nextSemver = amendedResult.value.semver;
      }
    }

    const matchSet = new Set(
      (params.matchOtherTexts ?? []).map((s) => s.trim().toLowerCase()).filter(Boolean)
    );
    const currentRecords = this.deps.coding.listAllCurrent(params.projectId);
    let affectedCount = 0;

    for (const rec of currentRecords) {
      if (isBlindCoreCodingRole(rec.codingRole)) continue;
      const fieldEntry = rec.payload.fields[params.fieldId] as Stage4FieldSingleChoice | undefined;
      if (fieldEntry && 'codes' in fieldEntry) {
        let isMatching = false;
        let newCodes = [...(fieldEntry.codes ?? [])];
        if (params.fromCode === 'OTHER' && fieldEntry.codes?.includes('OTHER') && fieldEntry.other_text?.trim()) {
          const matchesTarget =
            matchSet.size === 0 || matchSet.has(fieldEntry.other_text.trim().toLowerCase());
          if (matchesTarget) {
            newCodes = newCodes.map((c) => (c === 'OTHER' ? params.newCode : c));
            if (!newCodes.includes(params.newCode)) newCodes.push(params.newCode);
            isMatching = true;
          }
        } else if (params.fromCode !== 'OTHER' && fieldEntry.codes?.includes(params.fromCode)) {
          newCodes = newCodes.map((c) => (c === params.fromCode ? params.newCode : c));
          isMatching = true;
        }
        if (isMatching) {
          affectedCount++;
          const updatedPayload: Stage4Payload = {
            ...rec.payload,
            fields: {
              ...rec.payload.fields,
              [params.fieldId]: {
                ...fieldEntry,
                codes: Array.from(new Set(newCodes)),
                other_text: params.fromCode === 'OTHER' ? undefined : fieldEntry.other_text,
              },
            },
          };
          const evaluated = activeCodebook
            ? evaluateCodingPayload({
                payload: updatedPayload,
                codebook: activeCodebook as unknown as CodebookDef,
                fullText: '',
                verifyQuotes: false,
                allowIncomplete: true,
                consistencyRules: parentProto?.consistencyRules,
              })
            : null;
          const derived = evaluated
            ? evaluated.derived
            : deriveCodingVariables(updatedPayload, activeCodebook as unknown as CodebookDef);
          const updatedRecord: CodingRecordEntity = {
            ...rec,
            id: nextId(this.deps),
            codebookVersion: nextSemver,
            protocolVersionId: createdProtocolVersionId ?? rec.protocolVersionId,
            payload: evaluated ? evaluated.verifiedPayload : updatedPayload,
            validation: evaluated ? evaluated.validation : rec.validation,
            derived,
            status: evaluated ? evaluated.validation.status : rec.status,
            createdAt: nowIso,
          };
          this.deps.coding.supersedeRecord(params.projectId, rec.id, updatedRecord);
        }
      }
    }

    const amendment: ProtocolAmendmentEntity = {
      id: nextId(this.deps),
      projectId: params.projectId,
      fromProtocolVersion: params.fromProtocolVersion,
      toProtocolVersion: nextSemver,
      fieldId: params.fieldId,
      fromCode: params.fromCode,
      newCode: params.newCode,
      newLabel: params.newLabel,
      rationale: params.rationale,
      author: params.author ?? 'human',
      affectedRecordsCount: affectedCount,
      createdAt: nowIso,
    };

    this.deps.coding.insertAmendment(params.projectId, amendment);
    this.deps.auditEvents.insertProjectScoped(params.projectId, {
      id: nextId(this.deps),
      eventType: 'PROTOCOL_AMENDMENT_PROPOSED',
      entityType: 'PROTOCOL_AMENDMENT',
      entityId: amendment.id,
      payloadJson: JSON.stringify({ fieldId: params.fieldId, newCode: params.newCode, affectedCount }),
      createdAt: nowIso,
    });

    return { amendment, affectedCount, affectedRecordsCount: affectedCount };
  }

  listAmendments(projectId: string): ProtocolAmendmentEntity[] {
    return this.deps.coding.listAmendments(projectId);
  }

  private buildExportRecords(projectId: string, protocolVersionId?: string): {
    readonly exportRecords: readonly CodingExportPaperRecord[];
    readonly codebook: CodebookDef;
  } {
    const dataset = loadCodingOfRecordDataset(this.deps, projectId, protocolVersionId);
    return { exportRecords: dataset.exportRecords, codebook: dataset.codebook };
  }

  exportCodingLongCsv(projectId: string, protocolVersionId?: string): string {
    const { exportRecords, codebook } = this.buildExportRecords(projectId, protocolVersionId);
    return generateCodingLongCsv(exportRecords, codebook);
  }

  exportCodingWideCsv(projectId: string, protocolVersionId?: string): string {
    const { exportRecords, codebook } = this.buildExportRecords(projectId, protocolVersionId);
    return generateCodingWideCsv(exportRecords, codebook);
  }

  exportEvidenceSupplementCsv(projectId: string, protocolVersionId?: string): string {
    const { exportRecords } = this.buildExportRecords(projectId, protocolVersionId);
    return generateEvidenceSupplementCsv(exportRecords);
  }

  computeCodingAgreement(projectIdOrRecords1: string | readonly CodingRecordEntity[], records2?: readonly CodingRecordEntity[], results?: readonly FieldAgreementReportItem[]): string {
    return new CodingAgreementUseCases(this.deps).computeCodingAgreement(projectIdOrRecords1, records2, results);
  }
}

export function amendCodebook(deps: CodingAmendmentDepsWithLock, params: AmendCodebookParams) {
  return new CodingAmendmentUseCases(deps).amendCodebook(params);
}
export function listAmendments(deps: CodingAmendmentDepsWithLock, projectId: string): ProtocolAmendmentEntity[] {
  return new CodingAmendmentUseCases(deps).listAmendments(projectId);
}
export function exportCodingLongCsv(deps: CodingAmendmentDepsWithLock, projectId: string, protocolVersionId?: string): string {
  return new CodingAmendmentUseCases(deps).exportCodingLongCsv(projectId, protocolVersionId);
}
export function exportCodingWideCsv(deps: CodingAmendmentDepsWithLock, projectId: string, protocolVersionId?: string): string {
  return new CodingAmendmentUseCases(deps).exportCodingWideCsv(projectId, protocolVersionId);
}
export function exportEvidenceSupplementCsv(deps: CodingAmendmentDepsWithLock, projectId: string, protocolVersionId?: string): string {
  return new CodingAmendmentUseCases(deps).exportEvidenceSupplementCsv(projectId, protocolVersionId);
}
export function exportCodingAgreement(deps: CodingAmendmentDepsWithLock, projectId: string): string {
  return new CodingAmendmentUseCases(deps).computeCodingAgreement(projectId);
}
export function computeCodingAgreement(
  deps: CodingAmendmentDepsWithLock,
  projectIdOrR1: string | readonly CodingRecordEntity[],
  r2?: readonly CodingRecordEntity[],
  res?: readonly FieldAgreementReportItem[]
): string {
  return new CodingAmendmentUseCases(deps).computeCodingAgreement(projectIdOrR1, r2, res);
}

