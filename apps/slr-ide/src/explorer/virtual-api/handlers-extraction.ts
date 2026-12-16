import type { WorkbenchArchiveDb } from '@/domain/reporting/workbench-archive-types';

function jsonRes(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

export function handleExtractionRoutes(
  db: WorkbenchArchiveDb,
  pathname: string,
  sp: URLSearchParams
): Response | null {
  if (/^\/api\/projects\/[^/]+\/coding\/human-migration$/.exec(pathname)) {
    return jsonRes({ papersNeedingAction: 0, papers: [], totalPapers: 0, alreadyCurrent: 0 });
  }

  if (/^\/api\/projects\/[^/]+\/coding\/export$/.exec(pathname)) {
    const type = sp.get('type') ?? 'long';
    const exportsMap = db.coding.exports;
    if (type === 'wide') {
      return new Response(exportsMap.wide, {
        status: 200,
        headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="coding-wide.csv"' },
      });
    }
    if (type === 'supplement') {
      return new Response(exportsMap.supplement, {
        status: 200,
        headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="coding-supplement.csv"' },
      });
    }
    if (type === 'agreement') {
      return new Response(exportsMap.agreement, {
        status: 200,
        headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="coding-agreement.csv"' },
      });
    }
    return new Response(exportsMap.long, {
      status: 200,
      headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="coding-long.csv"' },
    });
  }

  if (/^\/api\/projects\/[^/]+\/coding$/.exec(pathname)) {
    if (sp.get('fulltextOnly') === '1') {
      return jsonRes({ pages: [], activeFile: null });
    }
    return jsonRes(db.coding.workbench ?? {});
  }

  return null;
}
