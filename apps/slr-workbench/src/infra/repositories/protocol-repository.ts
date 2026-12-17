import { and, desc, eq, isNull } from 'drizzle-orm';
import type { ConsistencyRule } from '@slr-magic/contracts';
import type { ProtocolRepositoryPort } from '@/application/ports';
import type { Codebook } from '@/domain/protocol/codebook-types';
import type { ProtocolDraftReferences } from '@/domain/protocol/protocol-discard';
import type {
  EligibilityCriterion,
  ProtocolPrompts,
  ProtocolSchemas,
  ProtocolStatus,
  ProtocolVersion,
  ProtocolStageSettingsSnapshot,
  QaThresholds,
} from '@/domain/protocol/protocol-version';
import {
  computeProtocolStageFingerprints,
  computeProtocolStageLineage,
  type ProtocolStageLineage,
  type StageFingerprints,
} from '@/domain/protocol/protocol-lineage';
import type { DrizzleDb } from '../db/connection';
import { protocolVersionsTable } from '../db/schema';
import { countProtocolVersionReferences } from './protocol-reference-queries';

type ProtocolRow = typeof protocolVersionsTable.$inferSelect;

function mapRowToProtocolVersion(
  row: ProtocolRow,
  resolveParent?: (parentId: string) => ProtocolVersion | null
): ProtocolVersion {
  let criteriaCache: ReadonlyArray<EligibilityCriterion> | undefined;
  let promptsCache: ProtocolPrompts | undefined;
  let schemasCache: ProtocolSchemas | undefined;
  let codebookCache: Codebook | undefined;
  let qaCache: QaThresholds | undefined;

  return {
    id: row.id,
    projectId: row.projectId,
    versionNumber: row.versionNumber,
    semver: row.semver,
    status: row.status as ProtocolStatus,
    parentVersionId:
      row.semver === '1.0.0' || row.semver === '1.1.0' ? null : row.parentVersionId,
    get criteria() {
      if (!criteriaCache) criteriaCache = JSON.parse(row.criteriaJson);
      return criteriaCache!;
    },
    get prompts() {
      if (!promptsCache) promptsCache = JSON.parse(row.promptsJson);
      return promptsCache!;
    },
    get schemas() {
      if (!schemasCache) schemasCache = JSON.parse(row.schemasJson);
      return schemasCache!;
    },
    get codebook() {
      if (!codebookCache) codebookCache = JSON.parse(row.codebookJson);
      return codebookCache!;
    },
    get consistencyRules() {
      return JSON.parse(row.consistencyRulesJson ?? '[]') as readonly ConsistencyRule[];
    },
    vizTemplateYaml: row.vizTemplateYaml ?? null,
    get qaThresholds() {
      if (!qaCache) qaCache = JSON.parse(row.qaThresholdsJson);
      return qaCache!;
    },
    contentSha256: row.contentSha256,
    changeNote: row.changeNote,
    createdAt: row.createdAt,
    frozenAt: row.frozenAt,
    hashScheme: (row.hashScheme as 1 | 2) ?? 1,
    stageSettingsSnapshot: row.stageSettingsSnapshotJson
      ? (JSON.parse(row.stageSettingsSnapshotJson) as ProtocolStageSettingsSnapshot)
      : null,
    get stageFingerprints() {
      if (row.stageFingerprintsJson) {
        return JSON.parse(row.stageFingerprintsJson) as StageFingerprints;
      }
      return computeProtocolStageFingerprints({
        prompts: this.prompts,
        schemas: this.schemas,
        stageSettingsSnapshot: this.stageSettingsSnapshot,
        codebook: this.codebook,
      });
    },
    get stageInheritance() {
      const parent =
        this.parentVersionId && resolveParent
          ? resolveParent(this.parentVersionId)
          : null;
      if (parent) {
        if (row.stageInheritanceJson) {
          const stored = JSON.parse(row.stageInheritanceJson) as ProtocolStageLineage;
          if (stored.STAGE_1?.parentFingerprint === null) {
            return stored;
          }
        }
        return computeProtocolStageLineage(this, parent);
      }
      if (row.stageInheritanceJson) {
        return JSON.parse(row.stageInheritanceJson) as ProtocolStageLineage;
      }
      return computeProtocolStageLineage(this, null);
    },
  };
}

function toInsertRow(projectId: string, protocol: ProtocolVersion) {
  return {
    id: protocol.id,
    projectId,
    versionNumber: protocol.versionNumber,
    semver: protocol.semver,
    status: protocol.status,
    parentVersionId: protocol.parentVersionId,
    criteriaJson: JSON.stringify(protocol.criteria),
    promptsJson: JSON.stringify(protocol.prompts),
    schemasJson: JSON.stringify(protocol.schemas),
    codebookJson: JSON.stringify(protocol.codebook),
    consistencyRulesJson: JSON.stringify(protocol.consistencyRules ?? []),
    vizTemplateYaml: protocol.vizTemplateYaml ?? null,
    qaThresholdsJson: JSON.stringify(protocol.qaThresholds),
    contentSha256: protocol.contentSha256,
    changeNote: protocol.changeNote,
    hashScheme: protocol.hashScheme ?? 1,
    createdAt: protocol.createdAt,
    frozenAt: protocol.frozenAt,
    stageSettingsSnapshotJson: protocol.stageSettingsSnapshot ? JSON.stringify(protocol.stageSettingsSnapshot) : null,
    stageFingerprintsJson: protocol.stageFingerprints ? JSON.stringify(protocol.stageFingerprints) : null,
    stageInheritanceJson: protocol.stageInheritance ? JSON.stringify(protocol.stageInheritance) : null,
  };
}

export class SqliteProtocolRepository implements ProtocolRepositoryPort {
  constructor(private readonly db: DrizzleDb) {}

  listByProject(projectId: string): ProtocolVersion[] {
    const rows = this.db
      .select()
      .from(protocolVersionsTable)
      .where(eq(protocolVersionsTable.projectId, projectId))
      .orderBy(desc(protocolVersionsTable.versionNumber))
      .all();
    const byId = new Map<string, ProtocolVersion>();
    for (const row of [...rows].reverse()) {
      const version = mapRowToProtocolVersion(row, (parentId) => byId.get(parentId) ?? null);
      byId.set(row.id, version);
    }
    return rows.map((row) => byId.get(row.id)!);
  }

  findById(projectId: string, protocolVersionId: string): ProtocolVersion | null {
    const row = this.db
      .select()
      .from(protocolVersionsTable)
      .where(and(eq(protocolVersionsTable.projectId, projectId), eq(protocolVersionsTable.id, protocolVersionId)))
      .get();
    return row ? mapRowToProtocolVersion(row, (parentId) => this.findById(projectId, parentId)) : null;
  }

  insert(projectId: string, protocol: ProtocolVersion): void {
    this.db.insert(protocolVersionsTable).values(toInsertRow(projectId, protocol)).run();
  }

  updateDraft(projectId: string, protocol: ProtocolVersion): void {
    this.db
      .update(protocolVersionsTable)
      .set({
        semver: protocol.semver,
        criteriaJson: JSON.stringify(protocol.criteria),
        promptsJson: JSON.stringify(protocol.prompts),
        schemasJson: JSON.stringify(protocol.schemas),
        codebookJson: JSON.stringify(protocol.codebook),
        qaThresholdsJson: JSON.stringify(protocol.qaThresholds),
        consistencyRulesJson: JSON.stringify(protocol.consistencyRules ?? []),
        vizTemplateYaml: protocol.vizTemplateYaml ?? null,
        contentSha256: protocol.contentSha256,
        changeNote: protocol.changeNote,
        hashScheme: protocol.hashScheme ?? 2,
        stageSettingsSnapshotJson: protocol.stageSettingsSnapshot ? JSON.stringify(protocol.stageSettingsSnapshot) : null,
      })
      .where(and(eq(protocolVersionsTable.projectId, projectId), eq(protocolVersionsTable.id, protocol.id), eq(protocolVersionsTable.status, 'DRAFT')))
      .run();
  }

  freeze(projectId: string, protocol: ProtocolVersion): void {
    this.db
      .update(protocolVersionsTable)
      .set({
        status: 'FROZEN',
        schemasJson: JSON.stringify(protocol.schemas),
        codebookJson: JSON.stringify(protocol.codebook),
        contentSha256: protocol.contentSha256,
        hashScheme: protocol.hashScheme ?? 1,
        frozenAt: protocol.frozenAt,
        stageSettingsSnapshotJson: protocol.stageSettingsSnapshot ? JSON.stringify(protocol.stageSettingsSnapshot) : null,
        stageFingerprintsJson: protocol.stageFingerprints ? JSON.stringify(protocol.stageFingerprints) : null,
        stageInheritanceJson: protocol.stageInheritance ? JSON.stringify(protocol.stageInheritance) : null,
      })
      .where(and(eq(protocolVersionsTable.projectId, projectId), eq(protocolVersionsTable.id, protocol.id), eq(protocolVersionsTable.status, 'DRAFT')))
      .run();
  }

  supersedeDraft(projectId: string, protocolVersionId: string): void {
    this.db
      .update(protocolVersionsTable)
      .set({ status: 'SUPERSEDED' })
      .where(and(eq(protocolVersionsTable.projectId, projectId), eq(protocolVersionsTable.id, protocolVersionId), eq(protocolVersionsTable.status, 'DRAFT')))
      .run();
  }

  supersedeAndInsert(projectId: string, supersedeId: string | null, newDraft: ProtocolVersion): void {
    this.db.transaction((tx) => {
      if (supersedeId) {
        tx.update(protocolVersionsTable)
          .set({ status: 'SUPERSEDED' })
          .where(and(eq(protocolVersionsTable.projectId, projectId), eq(protocolVersionsTable.id, supersedeId), eq(protocolVersionsTable.status, 'DRAFT')))
          .run();
      }
      tx.insert(protocolVersionsTable).values(toInsertRow(projectId, newDraft)).run();
    });
  }

  countReferences(
    projectId: string,
    protocolVersionId: string
  ): ProtocolDraftReferences {
    return countProtocolVersionReferences(this.db, projectId, protocolVersionId);
  }

  deleteDraft(projectId: string, protocolVersionId: string): void {
    this.db.transaction((tx) => {
      tx.delete(protocolVersionsTable)
        .where(
          and(
            eq(protocolVersionsTable.projectId, projectId),
            eq(protocolVersionsTable.id, protocolVersionId),
            eq(protocolVersionsTable.status, 'DRAFT'),
            isNull(protocolVersionsTable.frozenAt)
          )
        )
        .run();
    });
  }
}
