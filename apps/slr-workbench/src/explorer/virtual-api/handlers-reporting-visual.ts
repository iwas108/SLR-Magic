import type { WorkbenchArchiveDb } from '@/domain/reporting/workbench-archive-types';

function jsonRes(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function csvCell(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function buildStage1DecisionsFallbackCsv(db: WorkbenchArchiveDb): string {
  const header = 'record_id,identification_arm,title,year,stage1_decision,primary_reason,actor';
  const rows = db.journey.records
    .filter((r) => r.canonicalIntoId === null)
    .map((r) => {
      const det = db.journey.detailsByRecordId[r.recordId];
      const s1 = det?.stage1;
      const dec = s1?.effectiveDecision ?? r.steps.find((s) => s.stage === 'S1')?.summary ?? '';
      return [r.recordId, r.arm, r.title, r.year ?? '', dec, s1?.primaryReason ?? '', s1?.actor ?? r.decisionActor]
        .map(csvCell)
        .join(',');
    });
  return [header, ...rows].join('\r\n');
}

function buildQualityAppraisalFallbackCsv(db: WorkbenchArchiveDb): string {
  const header = 'record_id,identification_arm,title,year,qa_total,qa_band,actor';
  const rows = db.journey.records
    .filter((r) => r.canonicalIntoId === null && r.qaBand !== null)
    .map((r) => {
      const det = db.journey.detailsByRecordId[r.recordId];
      return [
        r.recordId, r.arm, r.title, r.year ?? '',
        r.qaTotal ?? det?.stage3?.qaTotal ?? '', r.qaBand ?? '',
        det?.stage3?.actor ?? r.decisionActor,
      ]
        .map(csvCell)
        .join(',');
    });
  return [header, ...rows].join('\r\n');
}

function resolveOfflineExportContent(db: WorkbenchArchiveDb, type: string): string {
  if (db.reportExports[type] !== undefined) return db.reportExports[type]!;
  if (type === 'prisma_counts_csv') return db.reportExports.prisma_counts ?? '';
  if (type === 'coding_wide') return db.coding.exports.wide;
  if (type === 'coding_long') return db.coding.exports.long;
  if (type === 'evidence_supplement') return db.coding.exports.supplement;
  if (type === 'coding_agreement') return db.validation.codingAgreementCsv.detail;
  if (type === 'independent_core_agreement') return db.validation.independentCoreCsv.detail;
  if (type === 'independent_core_summary') return db.validation.independentCoreCsv.summary;
  if (type === 'stage1_decisions') return buildStage1DecisionsFallbackCsv(db);
  if (type === 'quality_appraisal') return buildQualityAppraisalFallbackCsv(db);
  return '';
}

function buildOfflineVisualTemplates(db: WorkbenchArchiveDb): {
  readonly templates: readonly Record<string, unknown>[];
  readonly activeTemplate: string;
} {
  const embedded = db.twinAnatomy.data as
    | { template?: { fileName?: string; title?: string; sha256?: string } }
    | null;
  if (!embedded || typeof embedded !== 'object') {
    return { templates: [], activeTemplate: '' };
  }
  const activeTemplate = db.twinAnatomy.activeTemplate || embedded.template?.fileName || '';
  if (!activeTemplate) {
    return { templates: [], activeTemplate: '' };
  }
  const raw = Array.isArray(db.twinAnatomy.templates)
    ? (db.twinAnatomy.templates as Array<Record<string, unknown>>)
    : [];
  const matched = raw.find(
    (t) => t !== null && typeof t === 'object' && String(t.fileName ?? '') === activeTemplate
  );
  const base: Record<string, unknown> = matched ?? {
    fileName: activeTemplate,
    ...(embedded.template?.sha256 ? { sha256: embedded.template.sha256 } : {}),
  };
  const resolvedTitle =
    typeof base.title === 'string' && base.title.trim()
      ? base.title.trim()
      : String(embedded.template?.title?.trim() || activeTemplate);
  return {
    templates: [
      {
        ...base,
        title: resolvedTitle,
        fileName: activeTemplate,
        selectable: true,
        valid: true,
      },
    ],
    activeTemplate,
  };
}

export function handleReportingVisualRoutes(
  db: WorkbenchArchiveDb,
  pathname: string,
  sp: URLSearchParams
): Response | null {
  if (/^\/api\/projects\/[^/]+\/reports\/prisma\/svg$/.exec(pathname)) {
    return new Response(db.prisma.svg, {
      status: 200,
      headers: {
        'Content-Type': 'image/svg+xml; charset=utf-8',
        'Content-Disposition': 'attachment; filename="prisma_2020_flow.svg"',
      },
    });
  }

  if (/^\/api\/projects\/[^/]+\/reports\/prisma$/.exec(pathname)) {
    return jsonRes({
      metrics: db.prisma.metrics,
      svg: db.prisma.svg,
      activeProtocolVersionId: db.prisma.activeProtocolVersionId,
      activeProtocolSemver: db.prisma.activeProtocolSemver,
      availableProtocols: db.prisma.availableProtocols,
    });
  }

  if (/^\/api\/projects\/[^/]+\/reports\/summary$/.exec(pathname)) {
    return jsonRes(db.reportsSummary ?? {});
  }

  if (/^\/api\/projects\/[^/]+\/reports\/export-counts$/.exec(pathname)) {
    return jsonRes(db.exportCounts ?? null);
  }

  if (/^\/api\/projects\/[^/]+\/reports\/export$/.exec(pathname)) {
    const type = sp.get('type') ?? 'included_studies';
    const content = resolveOfflineExportContent(db, type);
    const isJson = type === 'prisma_counts_json' || type === 'methods_log' || type === 'protocol_files';
    const isMd = type === 'decisions_log';
    const ext = isJson ? 'json' : isMd ? 'md' : 'csv';
    const mime = isJson ? 'application/json' : isMd ? 'text/markdown' : 'text/csv';
    return new Response(content, {
      status: 200,
      headers: {
        'Content-Type': `${mime}; charset=utf-8`,
        'Content-Disposition': `attachment; filename="${type}.${ext}"`,
      },
    });
  }

  if (/^\/api\/projects\/[^/]+\/visual\/codebook-metrics$/.exec(pathname)) {
    return jsonRes(
      db.codebookMetrics ?? {
        codebookId: null,
        totalCodedStudies: 0,
        isLegacyRmn: false,
        fields: [],
        template2dSvg: null,
      },
    );
  }

  if (/^\/api\/projects\/[^/]+\/visual\/templates$/.exec(pathname)) {
    return jsonRes(buildOfflineVisualTemplates(db));
  }

  if (/^\/api\/projects\/[^/]+\/visual\/(?:anatomy|twin-anatomy)$/.exec(pathname)) {
    if (!db.twinAnatomy.data) {
      return jsonRes({ error: 'Twin anatomy data is not embedded in this offline archive.' }, 404);
    }
    return jsonRes(db.twinAnatomy.data);
  }

  return null;
}
