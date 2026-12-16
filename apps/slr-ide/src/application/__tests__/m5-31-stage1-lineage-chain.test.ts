import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { computePrisma2020Flow } from '@/domain/reporting/prisma-flow';
import { createContainer, type AppContainer } from '@/infra/container';
import * as schema from '@/infra/db/schema';
import { queryPrismaFlowData } from '@/infra/repositories/reporting-prisma-query';
import { getStageSources } from '@/infra/repositories/reporting-queries';
import { listStage1IncludedCanonicalRecords } from '../use-cases/fulltext-use-cases';
import { resolveStageSourceVersion } from '../use-cases/protocol-lineage-use-cases';
import { listEligibleCanonicalRecordsForStage } from '../use-cases/run-stage-helper';
import { buildM531ChainFixture } from './m5-31-setup';

describe('M5.31 - Stage 1 lineage resolution across 1.1.0 -> 1.2.0 -> 1.3.0 -> 1.4.0 -> 1.4.1', () => {
  let tempDir: string;
  let container: AppContainer;
  let prevPdfRoot: string | undefined;

  beforeEach(async () => {
    prevPdfRoot = process.env.SLR_PDF_ROOT;
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-m531-'));
    process.env.SLR_PDF_ROOT = path.join(tempDir, 'pdfs');
    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
    });
  });

  afterEach(() => {
    container?.close();
    if (prevPdfRoot === undefined) delete process.env.SLR_PDF_ROOT;
    else process.env.SLR_PDF_ROOT = prevPdfRoot;
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('resolves v1.4.1 STAGE_1 to v1.1.0 despite stored scheme-1 fingerprint mismatch and includes v1.1.0 INCLUDEs in sought, Stage 3 eligibility, and PRISMA', async () => {
    const { project, v110, v120, v130, v141, recordId } = await buildM531ChainFixture(container);

    const beforeV141 = container.sqlite
      .prepare('SELECT content_sha256, stage_fingerprints_json, stage_inheritance_json FROM protocol_versions WHERE id = ?')
      .get(v141.id);

    expect(resolveStageSourceVersion(container.protocols, project.id, v141.id, 'STAGE_1')).toEqual({
      sourceVersionId: v110.id,
      sourceSemver: '1.1.0',
      isInherited: true,
    });
    expect(resolveStageSourceVersion(container.protocols, project.id, v141.id, 'STAGE_2')).toEqual({
      sourceVersionId: v120.id,
      sourceSemver: '1.2.0',
      isInherited: true,
    });
    expect(resolveStageSourceVersion(container.protocols, project.id, v141.id, 'STAGE_3')).toEqual({
      sourceVersionId: v130.id,
      sourceSemver: '1.3.0',
      isInherited: true,
    });
    expect(resolveStageSourceVersion(container.protocols, project.id, v141.id, 'STAGE_4')).toEqual({
      sourceVersionId: v141.id,
      sourceSemver: '1.4.1',
      isInherited: false,
    });

    const sought = listStage1IncludedCanonicalRecords(container, project.id, v141.id);
    expect(sought.map((r) => r.id)).toEqual([recordId]);

    const s3Eligible = listEligibleCanonicalRecordsForStage(container, project.id, 'STAGE_3', v141.id);
    expect(s3Eligible.map((r) => r.id)).toEqual([recordId]);

    const prismaSources = getStageSources(container.sqlite, undefined, project.id, v141.id);
    expect(prismaSources.s1).toBe(v110.id);
    expect(prismaSources.s2).toBe(v120.id);
    expect(prismaSources.s3).toBe(v130.id);

    const db = drizzle(container.sqlite, { schema });
    const prismaInput = queryPrismaFlowData(db, project.id, v141.id, container.sqlite);
    const prismaFlow = computePrisma2020Flow(prismaInput);
    expect(prismaFlow.otherMethodsReportsSought).toBe(1);
    expect(prismaFlow.otherMethodsReportsAssessed).toBe(1);
    expect(prismaFlow.otherMethodsStudiesIncluded).toBe(1);
    expect(prismaFlow.totalStudiesIncluded).toBe(1);

    const afterV141 = container.sqlite
      .prepare('SELECT content_sha256, stage_fingerprints_json, stage_inheritance_json FROM protocol_versions WHERE id = ?')
      .get(v141.id);
    expect(afterV141).toEqual(beforeV141);
  }, 240_000);
});
