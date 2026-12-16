import { and, asc, desc, eq, inArray, isNull, notInArray } from 'drizzle-orm';
import type {
  SnowballIterationDto,
  SnowballLinkDto,
  SnowballSeedSummary,
} from '@/domain/snowballing/types';
import type { DrizzleDb } from '../db/connection';
import {
  humanDecisionsTable,
  recordsTable,
  recordSourcesTable,
  recordTagsTable,
  snowballIterationsTable,
  snowballLinksTable,
} from '../db/schema';
import {
  buildIterationDtos,
  buildLinkDtos,
  buildSeedSummaries,
  type SeedLinkInfo,
} from './snowball-repo-helpers';
import {
  queryBulkSeedChases,
  queryLatestSeedNotes,
} from './snowball-bulk-chase-queries';

export async function querySeedCandidates(
  db: DrizzleDb,
  projectId: string
): Promise<ReadonlyArray<SnowballSeedSummary>> {
  const records = db
    .select({
      id: recordsTable.id,
      title: recordsTable.title,
      authors: recordsTable.authors,
      year: recordsTable.year,
      doi: recordsTable.doi,
    })
    .from(recordsTable)
    .where(
      and(
        eq(recordsTable.projectId, projectId),
        isNull(recordsTable.canonicalIntoId)
      )
    )
    .all();

  if (records.length === 0) return [];

  // 1. Fetch benchmark tags
  const benchmarks = new Set(
    db
      .select({ recordId: recordTagsTable.recordId })
      .from(recordTagsTable)
      .where(
        and(
          eq(recordTagsTable.projectId, projectId),
          eq(recordTagsTable.tag, 'benchmark')
        )
      )
      .all()
      .map((r) => r.recordId)
  );

  // 2. Compute human Stage 2 confirmed includes
  // Order by createdAt ascending to determine latest standard decision per record
  const humanStage2Rows = db
    .select({
      recordId: humanDecisionsTable.recordId,
      decision: humanDecisionsTable.decision,
    })
    .from(humanDecisionsTable)
    .where(
      and(
        eq(humanDecisionsTable.projectId, projectId),
        inArray(humanDecisionsTable.stage, ['STAGE_2', 'STAGE2']),
        notInArray(humanDecisionsTable.mode, ['BLIND_AUDIT', 'INTRA_RATER', 'BLIND'])
      )
    )
    .orderBy(asc(humanDecisionsTable.createdAt))
    .all();

  const latestHumanDecisions = new Map<string, string | null>();
  for (const row of humanStage2Rows) {
    latestHumanDecisions.set(row.recordId, row.decision);
  }

  const humanStage2Includes = new Set<string>();
  for (const [recId, dec] of latestHumanDecisions.entries()) {
    if (dec === 'INCLUDE') {
      humanStage2Includes.add(recId);
    }
  }

  if (humanStage2Includes.size === 0) {
    return [];
  }

  // 3. Query snowball links to count backward and forward citations and latest dates
  const links = db
    .select({
      seedRecordId: snowballLinksTable.seedRecordId,
      direction: snowballLinksTable.direction,
      createdAt: snowballLinksTable.createdAt,
    })
    .from(snowballLinksTable)
    .where(eq(snowballLinksTable.projectId, projectId))
    .all();

  const linkInfoMap = new Map<string, SeedLinkInfo>();
  for (const l of links) {
    const cur = linkInfoMap.get(l.seedRecordId) ?? {
      backward: 0,
      forward: 0,
      backwardDate: null,
      forwardDate: null,
    };
    if (l.direction === 'BACKWARD') {
      const bDate =
        !cur.backwardDate || l.createdAt > cur.backwardDate
          ? l.createdAt
          : cur.backwardDate;
      linkInfoMap.set(l.seedRecordId, {
        ...cur,
        backward: cur.backward + 1,
        backwardDate: bDate,
      });
    } else if (l.direction === 'FORWARD') {
      const fDate =
        !cur.forwardDate || l.createdAt > cur.forwardDate
          ? l.createdAt
          : cur.forwardDate;
      linkInfoMap.set(l.seedRecordId, {
        ...cur,
        forward: cur.forward + 1,
        forwardDate: fDate,
      });
    }
  }

  const [bulkChaseMap, seedNoteMap] = await Promise.all([
    queryBulkSeedChases(db, projectId),
    queryLatestSeedNotes(db, projectId),
  ]);

  return buildSeedSummaries({
    records,
    benchmarks,
    humanStage2Includes,
    linkInfoMap,
    bulkChaseMap,
    seedNoteMap,
  });
}

export async function queryIterations(
  db: DrizzleDb,
  projectId: string
): Promise<ReadonlyArray<SnowballIterationDto>> {
  const iterations = db
    .select()
    .from(snowballIterationsTable)
    .where(eq(snowballIterationsTable.projectId, projectId))
    .orderBy(desc(snowballIterationsTable.iterationNumber))
    .all();

  if (iterations.length === 0) return [];

  const iterationIds = iterations.map((it) => it.id);
  const links = db
    .select({
      iterationId: snowballLinksTable.iterationId,
      seedRecordId: snowballLinksTable.seedRecordId,
      foundRecordId: snowballLinksTable.foundRecordId,
    })
    .from(snowballLinksTable)
    .where(
      and(
        eq(snowballLinksTable.projectId, projectId),
        inArray(snowballLinksTable.iterationId, iterationIds)
      )
    )
    .all();

  const primaryRecordIds = new Set(
    db
      .select({
        recordId: recordSourcesTable.recordId,
        batchId: recordSourcesTable.batchId,
      })
      .from(recordSourcesTable)
      .where(
        and(
          eq(recordSourcesTable.projectId, projectId),
          eq(recordSourcesTable.status, 'PRIMARY')
        )
      )
      .all()
      .map((rs) => `${rs.batchId}:${rs.recordId}`)
  );

  const recordTitles = new Map(
    db
      .select({ id: recordsTable.id, title: recordsTable.title })
      .from(recordsTable)
      .where(eq(recordsTable.projectId, projectId))
      .all()
      .map((r) => [r.id, r.title])
  );

  return buildIterationDtos({
    iterations,
    links,
    primaryRecordIds,
    recordTitles,
  });
}

export async function queryLinks(
  db: DrizzleDb,
  projectId: string,
  filter?: { iterationId?: string; seedRecordId?: string }
): Promise<ReadonlyArray<SnowballLinkDto>> {
  const conditions = [eq(snowballLinksTable.projectId, projectId)];
  if (filter?.iterationId) {
    conditions.push(eq(snowballLinksTable.iterationId, filter.iterationId));
  }
  if (filter?.seedRecordId) {
    conditions.push(eq(snowballLinksTable.seedRecordId, filter.seedRecordId));
  }

  const rawLinks = db
    .select()
    .from(snowballLinksTable)
    .where(and(...conditions))
    .all();

  if (rawLinks.length === 0) return [];

  const iterations = new Map(
    db
      .select({
        id: snowballIterationsTable.id,
        number: snowballIterationsTable.iterationNumber,
        batchId: snowballIterationsTable.batchId,
      })
      .from(snowballIterationsTable)
      .where(eq(snowballIterationsTable.projectId, projectId))
      .all()
      .map((it) => [it.id, it])
  );

  const records = new Map(
    db
      .select()
      .from(recordsTable)
      .where(eq(recordsTable.projectId, projectId))
      .all()
      .map((r) => [
        r.id,
        {
          title: r.title,
          authors: r.authors,
          year: r.year,
          doi: r.doi,
        },
      ])
  );

  const primarySources = new Set(
    db
      .select({
        recordId: recordSourcesTable.recordId,
        batchId: recordSourcesTable.batchId,
      })
      .from(recordSourcesTable)
      .where(
        and(
          eq(recordSourcesTable.projectId, projectId),
          eq(recordSourcesTable.status, 'PRIMARY')
        )
      )
      .all()
      .map((rs) => `${rs.batchId}:${rs.recordId}`)
  );

  return buildLinkDtos({ rawLinks, iterations, records, primarySources });
}
