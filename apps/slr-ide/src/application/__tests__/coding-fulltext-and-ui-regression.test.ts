import React from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handleGetCodingWorkbench } from '@/api/coding-handlers';
import type { CodingRecordEntity } from '@/domain/coding/types';
import { createContainer, type AppContainer } from '@/infra/container';
import { CodingFieldsFooter } from '@/ui/screens/coding/CodingFieldsHeader';
import { CodingQueuePanel } from '@/ui/screens/coding/CodingQueuePanel';
import type { CodingWorkbenchData, CodingWorkbenchItem } from '@/ui/screens/coding/types';
import { storeFullTextFile } from '../use-cases/fulltext-ingest';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { createSimpleTestPdf } from './fixtures/m4-pdf-fixtures';
import { extractRenderedText, mockCodingItem } from './fixtures/rendered-labels-fixtures';

async function seedIncludedStudy(params: {
  readonly container: AppContainer;
  readonly projectId: string;
  readonly title: string;
  readonly pages: ReadonlyArray<{ readonly pageNumber: number; readonly textRaw: string }>;
}): Promise<{ readonly recordId: string }> {
  const recRes = createManualRecord(params.container, params.projectId, { title: params.title });
  if (!recRes.ok || !recRes.value.recordId) throw new Error('Failed to create record');
  const recordId = recRes.value.recordId;
  const pdfBytes = await createSimpleTestPdf(params.title, params.pages[0]?.textRaw ?? 'Page 1 body');
  const attachRes = await storeFullTextFile(params.container, {
    projectId: params.projectId,
    recordId,
    fileName: `${recordId}.pdf`,
    relativePath: `pdfs/${params.projectId}/${recordId}.pdf`,
    matchedBy: 'MANUAL',
    source: 'MANUAL',
    rawContent: pdfBytes,
    preExtracted: {
      pageCount: params.pages.length,
      metadataDoi: null,
      pages: [...params.pages],
      extractorVersion: 2,
    },
  });
  if (!attachRes.ok) throw new Error('Failed to attach fulltext');
  params.container.fulltexts.insertFileCheckDecision(params.projectId, {
    id: `fcd-${attachRes.value.file.id}`,
    projectId: params.projectId,
    fileId: attachRes.value.file.id,
    actor: 'HUMAN',
    action: 'CONFIRM',
    note: 'confirmed',
    createdAt: params.container.clock.nowIso(),
  });
  for (const stage of ['STAGE_1', 'STAGE_2', 'STAGE_3'] as const) {
    params.container.screening.insertHumanDecision(params.projectId, {
      id: `dec-${stage}-${recordId}`,
      projectId: params.projectId,
      recordId,
      stage,
      mode: 'STANDARD',
      sampleId: null,
      decision: 'INCLUDE',
      primaryCode: 'NONE',
      allCodes: [],
      qaScoresJson: null,
      qaTotal: null,
      qaBand: null,
      rationale: 'included',
      protocolVersionId: null,
      createdAt: params.container.clock.nowIso(),
    });
  }
  return { recordId };
}

describe('Coding per-record fulltext loading & UI regression tests', () => {
  let container: AppContainer;

  beforeEach(async () => {
    container = await createContainer({ dbPath: ':memory:' });
  });

  afterEach(() => {
    container.close();
  });

  it('returns extracted pages for non-first records (#2 and #3) via fulltextOnly=1', async () => {
    const projRes = createProject(container, { name: 'Coding Fulltext Per Record' });
    if (!projRes.ok) throw new Error('Project creation failed');
    const projectId = projRes.value.id;
    const seedRes = seedProtocolFromDocs(container, projectId);
    if (!seedRes.ok) throw new Error('Seed failed');
    freezeProtocol(container, projectId, seedRes.value.id);

    const p1 = await seedIncludedStudy({
      container,
      projectId,
      title: 'Paper One',
      pages: [{ pageNumber: 1, textRaw: 'Alpha fulltext page one.' }],
    });
    const p2 = await seedIncludedStudy({
      container,
      projectId,
      title: 'Paper Two',
      pages: [
        { pageNumber: 1, textRaw: 'Beta fulltext page one.' },
        { pageNumber: 2, textRaw: 'Beta fulltext page two.' },
      ],
    });
    const p3 = await seedIncludedStudy({
      container,
      projectId,
      title: 'Paper Three',
      pages: [{ pageNumber: 1, textRaw: 'Gamma fulltext page one.' }],
    });

    const wbRes = await handleGetCodingWorkbench(
      projectId,
      new Request(`http://127.0.0.1/api/projects/${projectId}/coding`),
      container
    );
    expect(wbRes.status).toBe(200);
    const wb = (await wbRes.json()) as CodingWorkbenchData;
    expect(wb.items).toHaveLength(3);
    expect(wb.items[0]?.pages?.length).toBeGreaterThan(0);
    expect(wb.items[1]?.pages?.length).toBe(0);
    expect(wb.items[2]?.pages?.length).toBe(0);

    const expectedByRecId = new Map<string, string>([
      [p1.recordId, 'Alpha fulltext page one.'],
      [p2.recordId, 'Beta fulltext page two.'],
      [p3.recordId, 'Gamma fulltext page one.'],
    ]);

    for (const nonFirstItem of wb.items.slice(1)) {
      const recId = nonFirstItem.record.id;
      const ftRes = await handleGetCodingWorkbench(
        projectId,
        new Request(`http://127.0.0.1/api/projects/${projectId}/coding?recordId=${recId}&fulltextOnly=1`),
        container
      );
      expect(ftRes.status).toBe(200);
      const ft = (await ftRes.json()) as {
        hasFullText: boolean;
        pages: Array<{ pageNumber: number; text: string }>;
      };
      expect(ft.hasFullText).toBe(true);
      expect(ft.pages.map((p) => p.text).join('\n')).toContain(expectedByRecId.get(recId)!);
    }
  });

  it('renders wrappable footer without clipping and distinguishes AI only, Human reviewed, and Unsaved in queue', () => {
    const footerHtml = renderToString(
      React.createElement(CodingFieldsFooter, {
        shortId: '1Q5B3H52',
        dirty: true,
        isSaving: false,
        disabled: false,
        onSave: () => {},
      })
    );
    expect(footerHtml).toContain('data-testid="coding-fields-footer"');
    expect(footerHtml).toContain('flex-wrap');
    expect(footerHtml).toContain('Save Human Review *');
    expect(footerHtml).not.toContain('disabled=""');

    const aiItem = {
      ...(mockCodingItem as unknown as CodingWorkbenchItem),
      record: { ...(mockCodingItem.record as unknown as CodingWorkbenchItem['record']), id: 'rec-ai-1Q5B3H52' },
      studyStatus: 'AI_ONLY',
    };
    const humanItem = {
      ...(mockCodingItem as unknown as CodingWorkbenchItem),
      record: { ...(mockCodingItem.record as unknown as CodingWorkbenchItem['record']), id: 'rec-hu-F1GQKVBQ' },
      codingRecord: {
        ...(mockCodingItem.codingRecord as unknown as CodingRecordEntity),
        coderType: 'HUMAN' as const,
        studyStatus: 'VERIFIED' as const,
      },
      studyStatus: 'VERIFIED',
    };

    const queueHtml = renderToString(
      React.createElement(CodingQueuePanel, {
        items: [aiItem, humanItem],
        currentId: aiItem.record.id,
        unsavedRecordId: aiItem.record.id,
        filter: 'ALL',
        isCollapsed: false,
        onToggleCollapse: () => {},
        onSelectId: () => {},
        onFilterChange: () => {},
      })
    );
    const text = extractRenderedText(queueHtml);
    expect(text).toContain('AI only');
    expect(text).toContain('Human reviewed');
    expect(text).toContain('Unsaved');
    expect([...text.matchAll(/\b[A-Z][A-Z0-9]+_[A-Z0-9_]+\b/g)]).toEqual([]);
  });
});
