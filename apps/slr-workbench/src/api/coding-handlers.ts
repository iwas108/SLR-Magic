import { listCurrentCodingRecords, reviewCodingRecord } from '@/application/use-cases/coding-use-cases';
import {
  amendCodebook,
  exportCodingAgreement,
  exportCodingLongCsv,
  exportCodingWideCsv,
  exportEvidenceSupplementCsv,
  listAmendments,
} from '@/application/use-cases/coding-amendment-use-cases';
import {
  computeCodingWorkbenchStats,
  countCodingQueueFilters,
  selectLatestCodingByRecordId,
} from '@/domain/coding/queue-filters';
import { isBlindCoreCodingRole, type Stage4Payload } from '@/domain/coding/types';
import { extractMaxQuoteWordsFromStage4Schema, type CodebookDef } from '@/domain/coding/validate';
import { selectActiveFileForRecord } from '@/domain/fulltext/active-file-selection';
import { selectActiveProtocolVersion } from '@/domain/protocol/protocol-selection';
import { getDefaultContainer, type AppContainer } from '@/infra/container';
import { listStage4IncludedCanonicalRecords } from '@/application/use-cases/run-stage-helper';
import { loadStage3_4PilotSample } from '@/application/use-cases/pilot-sample-use-cases';
import { loadActiveIndependentCoreRecordIds } from '@/application/use-cases/independent-core-replacement-use-case';
import { resolveStage4BlindLockState } from '@/application/use-cases/independent-core-blindness';
import {
  derivePdfRemovedAfterCodingMap,
  handleGetCodingRecordFulltext,
  loadCodingRecordPages,
} from './coding-fulltext-helper';
import { formatPostCodingZodError, PostCodingActionSchema } from './coding-schemas';
import { indexWorkbenchHumanRows } from './coding-workbench-helpers';

export async function handleGetCodingWorkbench(
  projectId: string, _request: Request, containerOverride?: AppContainer
): Promise<Response> {
  const container = containerOverride ?? (await getDefaultContainer());
  const project = container.projects.findById(projectId);
  if (!project) {
    return Response.json({ error: `Project ${projectId} not found.` }, { status: 404 });
  }

  let selectedRecordId: string | null = null;
  let fulltextOnly = false;
  try {
    const url = new URL(_request.url, 'http://127.0.0.1');
    selectedRecordId = url.searchParams.get('recordId');
    fulltextOnly = url.searchParams.get('fulltextOnly') === '1';
  } catch {
    // fallback
  }
  if (fulltextOnly && selectedRecordId) {
    return handleGetCodingRecordFulltext(container, projectId, selectedRecordId);
  }

  const protocols = container.protocols.listByProject(projectId);
  const activeProtocol = selectActiveProtocolVersion(protocols);
  const codebook = (activeProtocol?.codebook ?? { fields: [] }) as unknown as CodebookDef;
  let maxQuoteWords = 50;
  try {
    const s4Schema = activeProtocol?.schemas?.stage4 as unknown as Record<string, unknown> | undefined;
    if (s4Schema) maxQuoteWords = extractMaxQuoteWordsFromStage4Schema(s4Schema);
  } catch {
    maxQuoteWords = 50;
  }
  const protocolById = new Map(protocols.map((p) => [p.id, p]));

  const records = listStage4IncludedCanonicalRecords(container, projectId, {
    requireActiveFile: false,
  });

  const codingRecords = listCurrentCodingRecords(container, projectId);
  const codingByRecordId = selectLatestCodingByRecordId(
    codingRecords,
    activeProtocol?.id ?? null
  );
  const pdfRemovedMap = derivePdfRemovedAfterCodingMap(container, projectId, codingByRecordId);
  const pilot = loadStage3_4PilotSample(container, projectId);
  const independentCoreRecordIds = loadActiveIndependentCoreRecordIds(container, projectId);
  const blindLock = resolveStage4BlindLockState(container, projectId);
  const allCoding = pilot || independentCoreRecordIds.length > 0 ? container.coding.listAll(projectId) : [];
  const { blindHumanByRecordId, incompleteHumanDraftByRecordId } = indexWorkbenchHumanRows(
    codingRecords,
    activeProtocol?.id ?? null
  );

  const targetRecordId = selectedRecordId ?? records[0]?.id;

  const allFiles = container.fulltexts.listFiles(projectId);
  const filesByRecord = new Map<string, (typeof allFiles)[number][]>();
  for (const f of allFiles) {
    const list = filesByRecord.get(f.recordId) ?? [];
    list.push(f);
    filesByRecord.set(f.recordId, list);
  }

  const items = records.map((r) => {
    const files = filesByRecord.get(r.id) ?? [];
    const activeFile = selectActiveFileForRecord({
      recordId: r.id,
      files,
      getFileDecision: (fileId) => container.fulltexts.findLatestDecisionByFile(projectId, fileId),
    });
    const pdfRemovedAfterScreening = Boolean(pdfRemovedMap.get(r.id));
    const targetFile =
      activeFile ??
      (pdfRemovedAfterScreening ? container.fulltexts.findLatestAnyFileByRecord(projectId, r.id) : null);
    const { pages: pagesData, fullTextSnippet } =
      targetFile && r.id === targetRecordId
        ? loadCodingRecordPages(container, projectId, targetFile)
        : { pages: [], fullTextSnippet: '' };
    const rawCoding = codingByRecordId.get(r.id) ?? null;
    const lockReason = blindLock.reasonByRecordId.get(r.id) ?? null;
    const independentCoreBlindPending = lockReason !== null;
    const coding = independentCoreBlindPending ? null : rawCoding;
    const pilotBlindPending = Boolean(
      pilot &&
        pilot.recordIds.includes(r.id) &&
        !allCoding.some(
          (c) =>
            c.recordId === r.id &&
            c.coderType === 'HUMAN' &&
            !isBlindCoreCodingRole(c.codingRole) &&
            c.supersededBy === null &&
            c.status !== 'INCOMPLETE' &&
            (!c.protocolVersionId || c.protocolVersionId === activeProtocol?.id)
        )
    );
    let itemCodebook: CodebookDef = codebook;
    if (!pilotBlindPending && !independentCoreBlindPending && coding?.protocolVersionId) {
      const p = protocolById.get(coding.protocolVersionId);
      if (p?.codebook) {
        itemCodebook = {
          ...(p.codebook as object),
          version: coding.codebookVersion ?? (p.codebook as { version?: string })?.version ?? p.semver,
        } as unknown as CodebookDef;
      }
    } else if (!pilotBlindPending && !independentCoreBlindPending && coding?.codebookVersion) {
      const isV1 = coding.codebookVersion.startsWith('1.');
      const matchingProto = isV1
        ? protocols.find(
            (p) =>
              p.semver.startsWith('1.') ||
              (p.codebook as { version?: string })?.version?.startsWith('1.')
          )
        : null;
      itemCodebook = {
        ...((matchingProto?.codebook as object) ?? codebook),
        version: coding.codebookVersion,
      } as unknown as CodebookDef;
    }
    const studyStatus = independentCoreBlindPending
      ? 'BLIND_LOCKED'
      : coding
        ? (coding.studyStatus ??
            (coding.coderType === 'AI'
              ? 'AI_ONLY'
              : coding.status === 'INCOMPLETE'
                ? 'IN_REVIEW'
                : 'VERIFIED'))
        : 'UNCODED';
    return {
      record: r,
      hasFullText: Boolean(activeFile),
      fullTextSnippet,
      pages: pagesData,
      codingRecord: coding,
      blindHumanRecord:
        lockReason === 'SNOWBALL_PRE_DRAW_LOCK'
          ? null
          : (blindHumanByRecordId.get(r.id) ?? null),
      incompleteHumanDraft: independentCoreBlindPending
        ? null
        : (incompleteHumanDraftByRecordId.get(r.id) ?? null),
      codebook: itemCodebook,
      activeFileId: activeFile?.id ?? null,
      studyStatus,
      pilotBlindPending,
      independentCoreBlindPending,
      blindLockReason: lockReason,
      pdfRemovedAfterScreening,
    };
  });

  const amendments = listAmendments(container, projectId);

  const pilotRecordIds = pilot ? pilot.recordIds : [];
  const stats = computeCodingWorkbenchStats(items);
  const filterCounts = countCodingQueueFilters(items, pilotRecordIds, independentCoreRecordIds);

  return Response.json({
    activeProtocol: activeProtocol
      ? {
          id: activeProtocol.id,
          semver: activeProtocol.semver,
          versionNumber: activeProtocol.versionNumber,
          status: activeProtocol.status,
        }
      : null,
    codebook,
    consistencyRules: activeProtocol?.consistencyRules ?? [],
    maxQuoteWords,
    items,
    amendments,
    stats,
    filterCounts,
    pilotRecordIds,
    independentCoreRecordIds,
  });
}

export async function handlePostCodingAction(
  projectId: string,
  request: Request,
  containerOverride?: AppContainer
): Promise<Response> {
  const raw: unknown = await request.json().catch(() => null);
  const parsed = PostCodingActionSchema.safeParse(raw);
  if (!parsed.success) {
    const formatted = formatPostCodingZodError(parsed.error, raw);
    return Response.json(
      { error: formatted.message, validationIssues: formatted.issues },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const container = containerOverride ?? (await getDefaultContainer());

  try {
    if (data.action === 'review') {
      const blindLock = resolveStage4BlindLockState(container, projectId);
      if (blindLock.reasonByRecordId.get(data.recordId) === 'SNOWBALL_PRE_DRAW_LOCK') {
        return Response.json(
          { error: 'Cannot save Stage 4 coding while this paper is under the D38 pre-draw blindness lock.' },
          { status: 409 }
        );
      }
      const reviewed = reviewCodingRecord(container, {
        projectId,
        recordId: data.recordId,
        payload: data.payload as unknown as Stage4Payload,
        reviewerId: data.reviewerId,
        protocolVersionId: data.protocolVersionId,
        notes: data.notes,
        studyStatus: data.studyStatus,
        requireNotesOnChanges: Boolean(data.requireNotesOnChanges),
        rejectIncomplete: data.rejectIncomplete,
        codingRole: data.codingRole,
        importedFromJson: data.importedFromJson,
      });
      return Response.json(reviewed, { status: 200 });
    }

    const amendment = amendCodebook(container, {
      projectId,
      fromProtocolVersion: data.fromProtocolVersion,
      toProtocolVersion: data.toProtocolVersion,
      fieldId: data.fieldId,
      fromCode: data.fromCode,
      newCode: data.newCode,
      newLabel: data.newLabel,
      rationale: data.rationale,
      matchOtherTexts: data.matchOtherTexts,
    });
    return Response.json(amendment, { status: 201 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return Response.json({ error: message }, { status: 400 });
  }
}

export async function handleExportCodingCsv(
  projectId: string,
  request: Request,
  containerOverride?: AppContainer
): Promise<Response> {
  const type = new URL(request.url).searchParams.get('type') ?? 'long';
  const container = containerOverride ?? (await getDefaultContainer());
  const blindLock = resolveStage4BlindLockState(container, projectId);
  const exporters: Record<string, () => string> = {
    wide: () => exportCodingWideCsv(container, projectId),
    supplement: () => exportEvidenceSupplementCsv(container, projectId),
    agreement: () => exportCodingAgreement(container, projectId),
    long: () => exportCodingLongCsv(container, projectId),
  };
  const exportFn = exporters[type] ?? exporters.long;
  const csvContent = exportFn ? exportFn() : exportCodingLongCsv(container, projectId);
  const filename = type === 'supplement' ? 'evidence_supplement.csv' : `coding_${type}.csv`;
  const headers: Record<string, string> = {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${filename}"`,
  };
  if (blindLock.lockedRecordIds.size > 0) {
    headers['X-SLR-Blind-Locked-Excluded'] = String(blindLock.lockedRecordIds.size);
  }
  return new Response(csvContent, {
    status: 200,
    headers,
  });
}
