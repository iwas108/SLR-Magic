import type { WorkbenchArchiveDb } from '@/domain/reporting/workbench-archive-types';

function jsonRes(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function csvRes(csv: string, filename: string): Response {
  return new Response(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
    },
  });
}

export function handleScreeningRoutes(
  db: WorkbenchArchiveDb,
  pathname: string,
  sp: URLSearchParams
): Response | null {
  const srcMatch = /^\/api\/projects\/[^/]+\/screening\/records\/([^/]+)\/source$/.exec(pathname);
  const reviewSrcMatch = /^\/api\/projects\/[^/]+\/review\/source$/.exec(pathname);
  if (srcMatch || reviewSrcMatch) {
    const recId = srcMatch ? decodeURIComponent(srcMatch[1]!) : (sp.get('recordId') ?? '');
    return jsonRes({
      recordId: recId,
      activeFile: null,
      fileNeedsCheck: false,
      fileDecision: null,
      pages: [],
      quoteChecks: [],
    });
  }

  if (/^\/api\/projects\/[^/]+\/screening\/stage3-agreement$/.exec(pathname)) {
    if (sp.get('format') === 'csv') {
      return csvRes(db.validation.stage3AgreementCsv, 'stage3-pilot-agreement.csv');
    }
    return jsonRes({ items: [] });
  }

  const reviewMatch = /^\/api\/projects\/[^/]+\/(?:review|screening\/stage([123]))$/.exec(pathname);
  if (reviewMatch) {
    const stageParam = reviewMatch[1] ? `STAGE_${reviewMatch[1]}` : (sp.get('stage') ?? 'STAGE_1');
    const base = (
      stageParam === 'STAGE_3'
        ? db.review.stage3
        : stageParam === 'STAGE_2'
          ? db.review.stage2
          : db.review.stage1
    ) as {
      items?: Array<{
        record?: { id?: string; title?: string; authors?: string; doi?: string };
        status?: {
          source?: string;
          effectiveDecision?: string | null;
          effectivePrimaryCode?: string | null;
          needsHuman?: boolean;
          latestStageResult?: { needsHumanReasons?: readonly string[] } | null;
        };
        tags?: readonly string[];
        disagreesWithV1?: boolean;
        disagreesWithRepeat?: boolean;
      }>;
      pilotRecordIds?: readonly string[];
      page?: Record<string, unknown>;
    } | null;

    if (!base) {
      return jsonRes({
        items: [],
        counts: {
          totalCanonical: 0, screenedCount: 0, unscreenedCount: 0, includedCount: 0,
          excludedCount: 0, needsHumanCount: 0, humanReviewedCount: 0,
          disagreementWithV1Count: 0, benchmarkCount: 0,
        },
        page: { limit: 50, cursor: null, nextCursor: null, prevCursor: null, totalFiltered: 0, positionOffset: 0 },
        recentHumanDecisions: [],
      });
    }
    const q = (sp.get('query') ?? sp.get('q') ?? '').trim().toLowerCase();
    const filter = sp.get('filter') ?? 'ALL_SCREENED';
    const subFilter = (sp.get('subFilter') ?? '').trim();
    const targetRecordId = (sp.get('record') ?? '').trim();
    const pilotSet = new Set(base.pilotRecordIds ?? []);
    const items = base.items ?? [];
    const filtered = items.filter((it) => {
      const st = it.status;
      if (filter === 'ALL_SCREENED' && st?.source === 'UNSCREENED') return false;
      if (filter === 'UNSCREENED' && st?.source !== 'UNSCREENED') return false;
      if (filter === 'NEEDS_HUMAN') {
        if (!st?.needsHuman) return false;
        if (subFilter && !(st.latestStageResult?.needsHumanReasons ?? []).includes(subFilter)) return false;
      }
      if (filter === 'INCLUDE' && st?.effectiveDecision !== 'INCLUDE') return false;
      if (filter === 'EXCLUDE') {
        if (st?.effectiveDecision !== 'EXCLUDE') return false;
        if (subFilter && st.effectivePrimaryCode !== subFilter) return false;
      }
      if (filter === 'HUMAN_REVIEWED' && st?.source !== 'HUMAN') return false;
      if (filter === 'DISAGREEMENT_V1' && !it.disagreesWithV1) return false;
      if (filter === 'REPEAT_DISAGREEMENT' && !it.disagreesWithRepeat) return false;
      if (filter === 'BENCHMARK' && !(it.tags ?? []).includes('benchmark')) return false;
      if (filter === 'PILOT_SAMPLE' && (!it.record?.id || !pilotSet.has(it.record.id))) return false;
      if (q) {
        const r = it.record;
        const hay = `${r?.id ?? ''} ${r?.title ?? ''} ${r?.authors ?? ''} ${r?.doi ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const targetIdx = targetRecordId ? filtered.findIndex((it) => it.record?.id === targetRecordId) : -1;
    return jsonRes({
      ...base,
      items: filtered,
      page: {
        limit: filtered.length || 50,
        cursor: null,
        nextCursor: null,
        prevCursor: null,
        totalFiltered: filtered.length,
        positionOffset: 0,
        ...(targetRecordId
          ? { targetRecordFound: targetIdx >= 0, targetRecordIndexInPage: targetIdx >= 0 ? targetIdx : null }
          : {}),
      },
    });
  }

  if (/^\/api\/projects\/[^/]+\/validation$/.exec(pathname)) {
    const codingKind = sp.get('codingAgreement');
    if (codingKind === 'detail' || codingKind === 'summary') {
      return csvRes(db.validation.codingAgreementCsv[codingKind], `coding-agreement-${codingKind}.csv`);
    }
    const indKind = sp.get('independentCoreAgreement');
    if (indKind === 'detail' || indKind === 'summary') {
      return csvRes(db.validation.independentCoreCsv[indKind], `independent-core-${indKind}.csv`);
    }
    return null;
  }

  return null;
}
