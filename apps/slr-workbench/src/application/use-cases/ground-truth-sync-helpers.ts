import type { GroundTruthItem, GroundTruthStage } from '@/domain/prompt-lab/ground-truth-types';
import type { GroundTruthUseCaseDeps } from './ground-truth-use-cases';

export function hydrateFullTextExcerpt(
  deps: GroundTruthUseCaseDeps,
  projectId: string,
  recordId: string,
  stage: GroundTruthStage
): string | undefined {
  if (stage === 'STAGE_1' || !deps.fulltext) return undefined;
  const file = deps.fulltext.findLatestFileByRecord(projectId, recordId);
  if (!file) return undefined;
  const pages = deps.fulltext.listFileTextsByFile(projectId, file.id);
  if (pages.length === 0) return undefined;
  return pages
    .slice(0, 12)
    .map((p) => `[Page ${p.pageNumber}]\n${p.textRaw}`)
    .join('\n\n')
    .slice(0, 24_000);
}

export function syncStage4CodingItems(
  deps: GroundTruthUseCaseDeps,
  projectId: string,
  recordsById: ReadonlyMap<string, { readonly title: string; readonly abstract: string; readonly year: number | null; readonly authors: string }>,
  itemsByRecord: Map<string, GroundTruthItem>
): number {
  if (!deps.coding) return 0;
  let added = 0;
  const coded = deps.coding.listAllCurrent(projectId).filter((c) => c.coderType === 'HUMAN');
  for (const c of coded) {
    const rec = recordsById.get(c.recordId);
    if (!rec) continue;
    itemsByRecord.set(c.recordId, {
      id: `coding-${c.recordId}`,
      recordId: c.recordId,
      title: rec.title,
      abstract: rec.abstract,
      fullTextExcerpt: hydrateFullTextExcerpt(deps, projectId, c.recordId, 'STAGE_4'),
      year: rec.year,
      authors: rec.authors,
      expectedDecision: 'INCLUDE',
      rationale: `Human coded (${c.codingRole})`,
      reviewerSource: `STAGE_4_CODING:${c.codingRole}`,
    });
    added += 1;
  }
  return added;
}
