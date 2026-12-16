import type { ScreeningContext } from './reporting-queries';

export interface ScreeningIndex {
  readonly s1ResByRec: Map<string, ScreeningContext['s1Res']>;
  readonly s2ResByRec: Map<string, ScreeningContext['s2Res']>;
  readonly s3ResByRec: Map<string, ScreeningContext['s3Res']>;
  readonly s1HumByRec: Map<string, ScreeningContext['s1Hum']>;
  readonly s2HumByRec: Map<string, ScreeningContext['s2Hum']>;
  readonly s3HumByRec: Map<string, ScreeningContext['s3Hum']>;
  readonly filesByRec: Map<string, ScreeningContext['files']>;
  readonly eventsByRec: Map<string, ScreeningContext['events']>;
  readonly decisionsByFile: Map<string, ScreeningContext['fileDecisions']>;
}

function pushToMap<T>(map: Map<string, T[]>, key: string, item: T): void {
  const arr = map.get(key);
  if (arr) {
    arr.push(item);
  } else {
    map.set(key, [item]);
  }
}

export function buildScreeningIndex(ctx: ScreeningContext): ScreeningIndex {
  const s1ResByRec = new Map<string, ScreeningContext['s1Res']>();
  for (const r of ctx.s1Res) pushToMap(s1ResByRec, r.recordId, r);
  const s2ResByRec = new Map<string, ScreeningContext['s2Res']>();
  for (const r of ctx.s2Res) pushToMap(s2ResByRec, r.recordId, r);
  const s3ResByRec = new Map<string, ScreeningContext['s3Res']>();
  for (const r of ctx.s3Res) pushToMap(s3ResByRec, r.recordId, r);
  const s1HumByRec = new Map<string, ScreeningContext['s1Hum']>();
  for (const h of ctx.s1Hum) pushToMap(s1HumByRec, h.recordId, h);
  const s2HumByRec = new Map<string, ScreeningContext['s2Hum']>();
  for (const h of ctx.s2Hum) pushToMap(s2HumByRec, h.recordId, h);
  const s3HumByRec = new Map<string, ScreeningContext['s3Hum']>();
  for (const h of ctx.s3Hum) pushToMap(s3HumByRec, h.recordId, h);
  const filesByRec = new Map<string, ScreeningContext['files']>();
  for (const f of ctx.files) pushToMap(filesByRec, f.recordId, f);
  const eventsByRec = new Map<string, ScreeningContext['events']>();
  for (const e of ctx.events) pushToMap(eventsByRec, e.recordId, e);
  const decisionsByFile = new Map<string, ScreeningContext['fileDecisions']>();
  for (const d of ctx.fileDecisions) pushToMap(decisionsByFile, d.fileId, d);

  return {
    s1ResByRec,
    s2ResByRec,
    s3ResByRec,
    s1HumByRec,
    s2HumByRec,
    s3HumByRec,
    filesByRec,
    eventsByRec,
    decisionsByFile,
  };
}
