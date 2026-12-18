import crypto from 'node:crypto';
import type { Prisma2020FlowMetrics } from '@/domain/reporting/types';
import type { IncludedStudyExportRow } from '@/domain/reporting/additional-exports';
import {
  buildPrisma2020ChecklistRows,
  generatePrisma2020ChecklistCsv,
  generatePrisma2020ChecklistMarkdown,
} from '@/domain/reporting/prisma-2020-checklist';
import {
  generateIncludedStudiesCslJson,
  generateIncludedStudiesRis,
  generateTable1Csv,
  generateTable1Markdown,
  type Table1StudyRow,
} from '@/domain/reporting/table1-and-citations';
import {
  generateCitationCff,
  generateFrictionlessDataPackageJson,
} from '@/domain/reporting/fair-metadata';
import { computePrisma2020Flow } from '@/domain/reporting/prisma-flow';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import { resolveStage4BlindLockState, type BlindLockDeps } from './independent-core-blindness';
import type { ReportingUseCaseDeps } from './reporting-use-cases';
import type { BundleFileEntry } from './replication-bundle-helpers';

function parseAuthors(raw: string): string[] {
  return raw
    .split(/;|\s+and\s+/i)
    .map((a) => a.trim())
    .filter(Boolean);
}

export function includedRowsToTable1(rows: readonly IncludedStudyExportRow[]): Table1StudyRow[] {
  return rows
    .filter((r) => r.reportRole === 'PRIMARY')
    .map((r) => ({
      id: r.shortId || r.recordId,
      title: r.title,
      authors: parseAuthors(r.authors ?? ''),
      year: r.year,
      venue: r.venue || null,
      doi: r.doi,
      arm: r.identificationArm,
      qaBand: r.qaBand,
      qaTotal: r.qaTotal,
      provenance: r.qaBand ? 'VERIFIED' : 'INCLUDED',
    }));
}

export function buildFairAndManuscriptBundleFiles(params: {
  readonly projectName: string;
  readonly projectDescription?: string;
  readonly protocolSemver: string;
  readonly hasFrozenProtocol: boolean;
  readonly metrics: Prisma2020FlowMetrics;
  readonly includedRows: readonly IncludedStudyExportRow[];
  readonly codedStudiesCount: number;
  readonly humanVerifiedCount: number;
  readonly hasValidationRun: boolean;
  readonly exportTimestamp: string;
  readonly existingFiles: readonly BundleFileEntry[];
}): BundleFileEntry[] {
  const table1Rows = includedRowsToTable1(params.includedRows);
  const checklistRows = buildPrisma2020ChecklistRows({
    projectName: params.projectName,
    protocolSemver: params.protocolSemver,
    hasFrozenProtocol: params.hasFrozenProtocol,
    metrics: params.metrics,
    codedStudiesCount: params.codedStudiesCount,
    humanVerifiedCount: params.humanVerifiedCount,
    hasValidationRun: params.hasValidationRun,
  });

  const manuscriptFiles: BundleFileEntry[] = [
    { path: 'prisma_2020_checklist.md', content: generatePrisma2020ChecklistMarkdown(checklistRows), encoding: 'utf8' },
    { path: 'prisma_2020_checklist.csv', content: generatePrisma2020ChecklistCsv(checklistRows), encoding: 'utf8' },
    { path: 'table1_included_studies.md', content: generateTable1Markdown(table1Rows), encoding: 'utf8' },
    { path: 'table1_included_studies.csv', content: generateTable1Csv(table1Rows), encoding: 'utf8' },
    {
      path: 'included_studies.ris',
      content: generateIncludedStudiesRis(table1Rows) || 'TY  - GEN\r\nTI  - No included studies recorded\r\nER  - \r\n',
      encoding: 'utf8',
    },
    { path: 'included_studies.csl.json', content: generateIncludedStudiesCslJson(table1Rows), encoding: 'utf8' },
    {
      path: 'CITATION.cff',
      content: generateCitationCff({
        title: params.projectName,
        version: params.protocolSemver,
        dateReleased: params.exportTimestamp,
        abstract: params.projectDescription,
      }),
      encoding: 'utf8',
    },
  ];

  const allSoFar = [...params.existingFiles, ...manuscriptFiles];
  const dataPackageJson = generateFrictionlessDataPackageJson({
    name: params.projectName,
    title: params.projectName,
    version: params.protocolSemver,
    createdAt: params.exportTimestamp,
    resources: allSoFar.map((f) => {
      const buf = Buffer.from(f.content, f.encoding === 'base64' ? 'base64' : 'utf8');
      const sha = f.sha256Override ?? crypto.createHash('sha256').update(buf).digest('hex');
      const bytes = f.sizeBytesOverride ?? buf.byteLength;
      return { path: f.path, sha256: sha, bytes };
    }),
  });

  return [...manuscriptFiles, { path: 'datapackage.json', content: dataPackageJson, encoding: 'utf8' }];
}

export function exportFairManuscriptArtifact(
  deps: ReportingUseCaseDeps,
  projectId: string,
  exportType: string,
  protocolVersionId?: string,
): { readonly content: string; readonly contentType: string; readonly fileName: string } | null {
  const project = deps.projects.findById(projectId);
  if (!project) return null;
  const activeProto = selectActiveProtocolVersion(deps.protocols.listByProject(projectId), protocolVersionId);
  const lockedIds = resolveStage4BlindLockState(deps as BlindLockDeps, projectId).lockedRecordIds;
  const includedRows = deps.reporting.getIncludedStudiesData?.(projectId, activeProto?.id, lockedIds) ?? [];
  const table1Rows = includedRowsToTable1(includedRows);

  if (exportType === 'table1_markdown') {
    return { content: generateTable1Markdown(table1Rows), contentType: 'text/markdown; charset=utf-8', fileName: 'table1_included_studies.md' };
  }
  if (exportType === 'table1_csv') {
    return { content: generateTable1Csv(table1Rows), contentType: 'text/csv; charset=utf-8', fileName: 'table1_included_studies.csv' };
  }
  if (exportType === 'included_studies_ris') {
    return { content: generateIncludedStudiesRis(table1Rows), contentType: 'application/x-research-info-systems; charset=utf-8', fileName: 'included_studies.ris' };
  }
  if (exportType === 'included_studies_csl_json') {
    return { content: generateIncludedStudiesCslJson(table1Rows), contentType: 'application/json; charset=utf-8', fileName: 'included_studies.csl.json' };
  }
  if (exportType === 'citation_cff') {
    return {
      content: generateCitationCff({
        title: project.name,
        version: activeProto?.semver ?? '1.0.0',
        dateReleased: new Date().toISOString().slice(0, 10),
        abstract: project.description,
      }),
      contentType: 'text/yaml; charset=utf-8',
      fileName: 'CITATION.cff',
    };
  }
  if (exportType === 'fair_datapackage') {
    const nowIso = new Date().toISOString();
    const cff = generateCitationCff({
      title: project.name,
      version: activeProto?.semver ?? '1.0.0',
      dateReleased: nowIso.slice(0, 10),
      abstract: project.description,
    });
    const candidates = [
      { path: 'table1_included_studies.csv', content: generateTable1Csv(table1Rows) },
      { path: 'included_studies.ris', content: generateIncludedStudiesRis(table1Rows) },
      { path: 'included_studies.csl.json', content: generateIncludedStudiesCslJson(table1Rows) },
      { path: 'CITATION.cff', content: cff },
    ];
    const resources = candidates.map((item) => {
      const buf = Buffer.from(item.content, 'utf8');
      return { path: item.path, sha256: crypto.createHash('sha256').update(buf).digest('hex'), bytes: buf.byteLength };
    });
    return {
      content: generateFrictionlessDataPackageJson({
        name: project.name,
        title: project.name,
        version: activeProto?.semver ?? '1.0.0',
        createdAt: nowIso,
        resources,
      }),
      contentType: 'application/json; charset=utf-8',
      fileName: 'datapackage.json',
    };
  }
  if (exportType === 'prisma_checklist_md' || exportType === 'prisma_checklist_csv') {
    const metrics = computePrisma2020Flow({
      ...deps.reporting.getPrismaFlowData(projectId, activeProto?.id, lockedIds),
      projectName: project.name,
    });
    const rows = buildPrisma2020ChecklistRows({
      projectName: project.name,
      protocolSemver: activeProto?.semver ?? '1.0.0',
      hasFrozenProtocol: activeProto?.status === 'FROZEN',
      metrics,
      codedStudiesCount: metrics.studiesCodedInStage4,
      humanVerifiedCount: includedRows.filter((r) => r.qaBand !== null).length,
      hasValidationRun: true,
    });
    return exportType === 'prisma_checklist_md'
      ? { content: generatePrisma2020ChecklistMarkdown(rows), contentType: 'text/markdown; charset=utf-8', fileName: 'prisma_2020_checklist.md' }
      : { content: generatePrisma2020ChecklistCsv(rows), contentType: 'text/csv; charset=utf-8', fileName: 'prisma_2020_checklist.csv' };
  }
  return null;
}
