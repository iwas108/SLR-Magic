import type { Prisma2020FlowMetrics, ReportExportCountsDto } from '@/domain/reporting/types';
import type { ReportsValidationSummary } from '@/domain/reporting/validation-summary';
import type { ProjectSummary, ReportingProtocolOption } from './reporting-workbench-types';

export async function fetchReportingProjects(): Promise<ProjectSummary[]> {
  const res = await fetch('/api/projects');
  if (!res.ok) throw new Error('Failed to load projects');
  const data = (await res.json()) as { projects: ProjectSummary[] };
  return data.projects ?? [];
}

export async function fetchReportingPrisma(
  projectId: string,
  pvId: string | null,
  signal: AbortSignal
): Promise<{
  metrics: Prisma2020FlowMetrics;
  svg: string;
  activeProtocolVersionId?: string;
  activeProtocolSemver?: string;
  availableProtocols?: ReadonlyArray<ReportingProtocolOption>;
}> {
  const qs = pvId ? `?protocolVersionId=${encodeURIComponent(pvId)}` : '';
  const res = await fetch(`/api/projects/${projectId}/reports/prisma${qs}`, { signal });
  if (!res.ok) throw new Error('Failed to load PRISMA 2020 metrics');
  return (await res.json()) as {
    metrics: Prisma2020FlowMetrics;
    svg: string;
    activeProtocolVersionId?: string;
    activeProtocolSemver?: string;
    availableProtocols?: ReadonlyArray<ReportingProtocolOption>;
  };
}

export async function fetchReportingValidationSummary(
  projectId: string,
  pvId: string | null,
  signal: AbortSignal
): Promise<ReportsValidationSummary | null> {
  const qs = pvId ? `?protocolVersionId=${encodeURIComponent(pvId)}` : '';
  const res = await fetch(`/api/projects/${projectId}/reports/summary${qs}`, { signal });
  if (!res.ok) return null;
  const data = (await res.json()) as { validationSummary?: ReportsValidationSummary };
  return data.validationSummary ?? null;
}

export async function fetchReportingExportCounts(
  projectId: string,
  pvId: string | null,
  signal: AbortSignal
): Promise<ReportExportCountsDto | null> {
  const qs = pvId ? `?protocolVersionId=${encodeURIComponent(pvId)}` : '';
  const res = await fetch(`/api/projects/${projectId}/reports/export-counts${qs}`, { signal });
  if (!res.ok) return null;
  return (await res.json()) as ReportExportCountsDto;
}

export async function postVerificationPackExport(
  projectId: string,
  protocolVersionId: string | null,
  since?: string
): Promise<{ relativeOutputDir: string; includedCount: number; decisionsSinceCount: number }> {
  const params = new URLSearchParams();
  if (protocolVersionId) params.set('protocolVersionId', protocolVersionId);
  if (since) params.set('since', since);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const res = await fetch(`/api/projects/${projectId}/reports/verification-pack${qs}`, { method: 'POST' });
  const data = (await res.json()) as {
    relativeOutputDir?: string;
    includedCount?: number;
    decisionsSinceCount?: number;
    error?: string;
  };
  if (!res.ok) throw new Error(data.error ?? 'Failed to export verification pack');
  return {
    relativeOutputDir: data.relativeOutputDir ?? 'exports/verification/',
    includedCount: data.includedCount ?? 0,
    decisionsSinceCount: data.decisionsSinceCount ?? 0,
  };
}

export async function fetchReportingPrismaPdfBytes(
  projectId: string,
  protocolVersionId: string | null
): Promise<Uint8Array> {
  const pvParam = protocolVersionId ? `?protocolVersionId=${protocolVersionId}` : '';
  const res = await fetch(`/api/projects/${projectId}/reports/prisma/pdf${pvParam}`);
  if (!res.ok) throw new Error('Failed to generate PRISMA 2020 PDF diagram');
  return new Uint8Array(await res.arrayBuffer());
}
