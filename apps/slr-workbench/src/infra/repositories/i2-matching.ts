export interface RecordData {
  readonly v1PaperId: string;
  readonly v2Id: string;
  readonly title: string;
  readonly year: number;
  readonly doi: string;
}

export function indexEdgeRecords(
  edgePapers: ReadonlyArray<Record<string, unknown>>,
  edgePaperIdToV2Id: Map<string, string>,
  edgeByDoi: Map<string, RecordData>,
  edgeByTitleYear: Map<string, RecordData>,
  ulidFn: () => string,
  normalizeDoiFn: (d: string | null | undefined) => string | null,
  normalizeTitleFn: (t: string | null | undefined) => string
): void {
  for (const ep of edgePapers) {
    const v2RecId = ulidFn();
    const pid = ep['Paper_ID'] as string;
    edgePaperIdToV2Id.set(pid, v2RecId);
    const d = normalizeDoiFn(ep['DOI'] as string);
    const item: RecordData = {
      v1PaperId: pid,
      v2Id: v2RecId,
      title: (ep['Title'] as string) || '',
      year: Number(ep['Year'] || 0),
      doi: (ep['DOI'] as string) || '',
    };
    if (d) edgeByDoi.set(d, item);
    const normT = normalizeTitleFn(ep['Title'] as string);
    if (normT) edgeByTitleYear.set(`${normT}::${ep['Year'] || ''}`, item);
  }
}

export function matchCrsRecord(
  cp: Record<string, unknown>,
  edgeByDoi: ReadonlyMap<string, RecordData>,
  edgeByTitleYear: ReadonlyMap<string, RecordData>,
  normalizeDoiFn: (d: string | null | undefined) => string | null,
  normalizeTitleFn: (t: string | null | undefined) => string
): RecordData | null {
  const d = normalizeDoiFn(cp['DOI'] as string);
  if (d && edgeByDoi.has(d)) return edgeByDoi.get(d)!;
  const normT = normalizeTitleFn(cp['Title'] as string);
  if (normT) {
    const key = `${normT}::${cp['Year'] || ''}`;
    if (edgeByTitleYear.has(key)) return edgeByTitleYear.get(key)!;
  }
  return null;
}
