import type { WorkbenchArchiveDb } from '@/domain/reporting/workbench-archive-types';
import { buildRecordDetail, handleRecordsListRoute, jsonCoreRes } from './handlers-core-records';
import { handleJourneyRoute } from './handlers-core-journey';

export function handleCoreRoutes(
  db: WorkbenchArchiveDb,
  pathname: string,
  sp: URLSearchParams
): Response | null {
  if (pathname === '/api/projects') {
    return jsonCoreRes({ projects: [db.project] });
  }
  if (/^\/api\/projects\/[^/]+\/config$/.exec(pathname)) {
    return jsonCoreRes({ config: db.workflowConfig ?? null });
  }
  if (/^\/api\/projects\/[^/]+\/hitl\/track-b$/.exec(pathname)) {
    return jsonCoreRes(
      db.hitlSummary ?? {
        provenanceSummary: {
          totalIncluded: 0,
          humanVerifiedCount: 0,
          humanSupervisedUnanimousCount: 0,
          pendingCount: 0,
        },
        consistencyRuns: [],
      }
    );
  }
  if (/^\/api\/projects\/[^/]+\/protocols?$/.exec(pathname)) {
    const versions = (db.protocols.versions as Array<Record<string, unknown>>).map((v) => ({
      ...v,
      componentHashes: v.componentHashes ?? {
        overallSha256: String(v.contentSha256 ?? ''),
        criteriaSha256: '',
        codebookSha256: '',
        promptsSha256: '',
        qaThresholdsSha256: '',
      },
    }));
    return jsonCoreRes({ versions });
  }

  const recDetailMatch = /^\/api\/projects\/[^/]+\/records\/([^/]+)$/.exec(pathname);
  if (recDetailMatch) {
    const detail = buildRecordDetail(db, decodeURIComponent(recDetailMatch[1]!));
    return detail ? jsonCoreRes(detail) : jsonCoreRes({ error: 'Record not found' }, 404);
  }
  if (/^\/api\/projects\/[^/]+\/records$/.exec(pathname)) {
    return handleRecordsListRoute(db, sp);
  }
  if (/^\/api\/projects\/[^/]+\/journey$/.exec(pathname)) {
    return handleJourneyRoute(db, sp);
  }
  return null;
}
