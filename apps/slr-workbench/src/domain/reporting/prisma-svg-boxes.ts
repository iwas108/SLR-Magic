import type { Prisma2020FlowMetrics } from './types';

const XML_ESCAPE_MAP: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };

function escapeXml(unsafe: string): string {
  if (!unsafe || !/[&<>"']/.test(unsafe)) return unsafe;
  return unsafe.replace(/[&<>"']/g, (m) => XML_ESCAPE_MAP[m]!);
}

export function renderBox(params: {
  readonly boxId?: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly title: string;
  readonly lines: ReadonlyArray<string>;
  readonly rawLines?: ReadonlyArray<string>;
  readonly fill?: string;
  readonly href: string;
}): string {
  const { boxId, x, y, width, height, title, lines, rawLines = lines, fill = '#ffffff', href } = params;
  const lineEls = lines
    .map((l, i) => `<text x="${x + 12}" y="${y + 38 + i * 16}" font-size="12" fill="#374151" font-family="system-ui, -apple-system, sans-serif">${escapeXml(l)}</text>`)
    .join('\n');
  const descEl = `<desc>${escapeXml(rawLines.join('\n'))}</desc>`;
  const content = `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="4" fill="${fill}" stroke="#1f2937" stroke-width="1.5" />\n<text x="${x + 12}" y="${y + 22}" font-size="13" font-weight="600" fill="#111827" font-family="system-ui, -apple-system, sans-serif">${escapeXml(title)}</text>\n${descEl}\n${lineEls}`;
  const boxIdAttr = boxId ? ` data-box-id="${escapeXml(boxId)}"` : '';
  return `<a href="${escapeXml(href)}"${boxIdAttr} data-box-title="${escapeXml(title)}" style="cursor: pointer;"><g class="prisma-clickable-box hover:opacity-80 transition-opacity">\n${content}\n</g></a>`;
}

export function renderLine(x1: number, y1: number, x2: number, y2: number): string {
  return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#1f2937" stroke-width="1.5" />`;
}

export function renderArrow(x1: number, y1: number, x2: number, y2: number): string {
  return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#1f2937" stroke-width="1.5" marker-end="url(#arrow)" />`;
}

export function buildIdentificationRowLines(m: Prisma2020FlowMetrics) {
  const dbLines: string[] = [];
  if (m.databaseBreakdown && m.databaseBreakdown.length > 0) {
    for (const db of m.databaseBreakdown) dbLines.push(`• ${db.name}: n = ${db.count}`);
    const totalIdent = m.databaseHitsReported > 0 ? m.databaseHitsReported : m.databaseRecordsIdentified;
    dbLines.push(`Total: n = ${totalIdent}`);
  } else {
    dbLines.push(`Databases searched: ${m.databasesSearchedCount}`);
    dbLines.push(`Hits reported: n = ${m.databaseHitsReported}`);
    dbLines.push(`Records imported: n = ${m.databaseRecordsIdentified}`);
  }

  const removalLines: string[] = [
    `• Duplicate records removed: n = ${m.databaseDuplicatesRemoved}`,
    `• Marked ineligible by automation tools: n = ${m.databaseAutomationRemoved ?? 0}`, // invariant-ok: optional PRISMA field
  ];
  if (m.databaseAutomationBreakdown && m.databaseAutomationBreakdown.length > 0) {
    for (const b of m.databaseAutomationBreakdown) {
      const armSuffix = b.armBreakdown ? ` = ${b.armBreakdown}` : '';
      removalLines.push(`  - ${b.name}: ${b.count.toLocaleString()}${armSuffix}`);
    }
  }
  removalLines.push(`• Removed for other reasons: n = ${m.databaseOtherRemoved ?? 0}`); // invariant-ok: optional PRISMA field

  const otherIdentLines: string[] = [];
  if (m.otherMethodsBreakdown && m.otherMethodsBreakdown.length > 0) {
    for (const om of m.otherMethodsBreakdown) {
      const detailParts: string[] = [];
      if (om.armBreakdown) detailParts.push(om.armBreakdown);
      if (om.hitsReported && om.hitsReported !== om.count) {
        detailParts.push(`of ${om.hitsReported.toLocaleString('en-US')} hits`);
      }
      const suffix = detailParts.length > 0 ? ` (${detailParts.join('; ')})` : '';
      otherIdentLines.push(`${om.name}: n = ${om.count.toLocaleString('en-US')}${suffix}`);
    }
    if (m.otherMethodsBreakdown.length > 1) {
      otherIdentLines.push(`Total identified: n = ${m.otherMethodsRecordsIdentified.toLocaleString('en-US')}`);
    }
  } else {
    otherIdentLines.push(`Citation chasing (backward/forward): n = ${m.otherMethodsRecordsIdentified}`);
  }

  const otherAutoRemoved = m.otherMethodsAutomationRemoved ?? 0; // invariant-ok: optional PRISMA field
  const otherOtherRemoved = m.otherMethodsOtherRemoved ?? 0; // invariant-ok: optional PRISMA field
  if (otherAutoRemoved > 0) {
    const reasonText = m.otherMethodsAutomationReason || 'ineligible document type or language';
    otherIdentLines.push(`Removed before screening — ${reasonText}: n = ${otherAutoRemoved.toLocaleString('en-US')}`);
  }
  if (otherOtherRemoved > 0) {
    otherIdentLines.push(`Removed for other reasons: n = ${otherOtherRemoved.toLocaleString('en-US')}`);
  }

  otherIdentLines.push(`Duplicates removed: n = ${m.otherMethodsDuplicatesRemoved.toLocaleString('en-US')}`);
  const otherUnique =
    m.otherMethodsUniqueRecords ??
    Math.max(0, m.otherMethodsRecordsIdentified - otherAutoRemoved - otherOtherRemoved - m.otherMethodsDuplicatesRemoved);
  otherIdentLines.push(`Unique records: n = ${otherUnique.toLocaleString('en-US')}`);

  if (m.otherStage1Excluded > 0) {
    otherIdentLines.push(`Stage 1 excluded: n = ${m.otherStage1Excluded}`);
    for (const r of m.otherStage1ExclusionReasons) {
      otherIdentLines.push(`• ${r.label} (n = ${r.count})`);
    }
  }

  return { dbLines, removalLines, otherIdentLines };
}

export function buildScreeningAndRetrievalLines(m: Prisma2020FlowMetrics) {
  const s1ScreenedLines = [
    `Title & Abstract screening: n = ${m.stage1Screened}`,
    ...(m.awaitingStage1Screening > 0 ? [`Awaiting screening: n = ${m.awaitingStage1Screening}`] : []),
  ];
  const s1ExclLines = [`Total excluded (n = ${m.stage1Excluded})`];
  for (const r of m.stage1ExclusionReasons) s1ExclLines.push(`• ${r.label} (n = ${r.count})`);
  const otherSoughtLines = [`Reports sought: n = ${m.otherMethodsReportsSought}`];
  if (m.otherMethodsReportsNotRetrieved > 0) {
    otherSoughtLines.push(`Reports not retrieved: n = ${m.otherMethodsReportsNotRetrieved}`);
    for (const r of m.otherMethodsNotRetrievedReasons ?? []) {
      if (r.count > 0) otherSoughtLines.push(`• ${r.reason} (n = ${r.count})`);
    }
  }

  const soughtLines = [
    `Full texts sought: n = ${m.fulltextReportsSought}`,
    ...(m.awaitingRetrieval > 0 ? [`Awaiting retrieval: n = ${m.awaitingRetrieval}`] : []),
  ];
  const notRetLines = [`Total not retrieved (n = ${m.fulltextReportsNotRetrieved})`];
  for (const r of m.fulltextNotRetrievedReasons) {
    if (r.count > 0) notRetLines.push(`• ${r.reason} (n = ${r.count})`);
  }

  const assessedLines = [
    `Full-text eligibility assessed: n = ${m.fulltextReportsAssessed}`,
    ...(m.awaitingStage2Assessment > 0 ? [`Awaiting assessment: n = ${m.awaitingStage2Assessment}`] : []),
  ];
  const s2ExclLines = [`Total excluded (n = ${m.fulltextReportsExcluded})`];
  for (const r of m.stage2ExclusionReasons) s2ExclLines.push(`• ${r.label} (n = ${r.count})`);
  const otherAssessedLines = [
    `Reports assessed: n = ${m.otherMethodsReportsAssessed}`,
    ...(m.otherMethodsReportsExcluded > 0 ? [`Reports excluded: n = ${m.otherMethodsReportsExcluded}`] : []),
  ];
  if (m.otherMethodsExclusionReasons && m.otherMethodsExclusionReasons.length > 0) {
    for (const r of m.otherMethodsExclusionReasons) {
      otherAssessedLines.push(`• ${r.label} (n = ${r.count})`);
    }
  }

  return { s1ScreenedLines, s1ExclLines, otherSoughtLines, soughtLines, notRetLines, assessedLines, s2ExclLines, otherAssessedLines };
}
