import type {
  IdentificationRepositoryPort,
  ProjectRepositoryPort,
  ProtocolRepositoryPort,
} from '@/application/ports';
import type { CodingRepositoryPort } from '@/application/ports/coding-ports';
import type { ValidationRepositoryPort } from '@/application/ports/validation-ports';
import { isBlindCoreCodingRole, type CodingRecordEntity } from '@/domain/coding/types';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import { err, ok, type Result } from '@/domain/shared/result';
import {
  generateCodingCheckDetailCsv,
  generateCodingCheckSummaryCsv,
  type CodingCheckExportPair,
} from '@/domain/validation/coding-check-export';

export interface CodingCheckExportDeps {
  readonly projects: ProjectRepositoryPort;
  readonly validation: ValidationRepositoryPort;
  readonly protocols: ProtocolRepositoryPort;
  readonly identification: IdentificationRepositoryPort;
  readonly coding: CodingRepositoryPort;
}

export type CodingCheckExportKind = 'detail' | 'summary';

export function exportStage4PilotAgreementCsv(
  deps: CodingCheckExportDeps,
  projectId: string,
  kind: CodingCheckExportKind
): Result<string> {
  const project = deps.projects.findById(projectId);
  if (!project) return err('NOT_FOUND', `Project ${projectId} not found.`);

  const samples = deps.validation.listSamples(projectId);
  const blindSample =
    samples.find((s) => s.sampleType === 'STAGE3_4_PILOT') ??
    samples.find((s) => s.sampleType === 'BLIND_CODING');
  if (!blindSample) {
    return err('NOT_FOUND', 'No Stage 4 pilot or blind coding sample found.');
  }

  const members = deps.validation.listSampleMembers(projectId, blindSample.id);
  const memberSet = new Set(members.map((m) => m.recordId));

  const protocols = deps.protocols.listByProject(projectId);
  const activeProtocol = selectActiveProtocolVersion(protocols);
  const codebookFields = activeProtocol?.codebook?.fields ?? [];
  if (codebookFields.length === 0) {
    return err('CONFLICT', 'Active protocol has no codebook fields.');
  }

  const recordsById = new Map(
    deps.identification.listRecords(projectId).map((r) => [r.id, r])
  );

  const allCoding = deps.coding.listAll(projectId);
  const codingByRecord = new Map<
    string,
    { ai?: CodingRecordEntity; human?: CodingRecordEntity }
  >();
  for (const rec of allCoding) {
    if (!memberSet.has(rec.recordId) || rec.supersededBy !== null || isBlindCoreCodingRole(rec.codingRole)) continue;
    if (activeProtocol && rec.protocolVersionId && rec.protocolVersionId !== activeProtocol.id) continue;
    if (rec.status === 'INCOMPLETE') continue;
    const current = codingByRecord.get(rec.recordId) ?? {};
    if (rec.coderType === 'AI') {
      if (!current.ai || rec.createdAt > current.ai.createdAt) current.ai = rec;
    } else if (rec.coderType === 'HUMAN') {
      if (!current.human || rec.createdAt > current.human.createdAt) current.human = rec;
    }
    codingByRecord.set(rec.recordId, current);
  }

  const pairs: CodingCheckExportPair[] = [];
  for (const m of members) {
    const entry = codingByRecord.get(m.recordId);
    if (!entry?.ai || !entry?.human) continue;
    pairs.push({
      recordId: m.recordId,
      recordTitle: recordsById.get(m.recordId)?.title ?? '',
      humanCodingId: entry.human.id,
      humanCreatedAt: entry.human.createdAt,
      aiCodingId: entry.ai.id,
      aiCreatedAt: entry.ai.createdAt,
      aiPayload: entry.ai.payload,
      humanPayload: entry.human.payload,
    });
  }

  const csv =
    kind === 'summary'
      ? generateCodingCheckSummaryCsv(codebookFields, pairs)
      : generateCodingCheckDetailCsv(codebookFields, pairs);
  return ok(csv);
}
