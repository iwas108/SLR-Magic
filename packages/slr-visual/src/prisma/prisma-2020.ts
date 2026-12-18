export interface Prisma2020Counts {
  identifiedDatabases: number;
  identifiedRegisters: number;
  identifiedOtherMethods: number;
  duplicatesRemoved: number;
  automationIneligible: number;
  otherRemovedBeforeScreening: number;
  recordsScreened: number;
  recordsExcludedTitleAbstract: number;
  reportsSoughtForRetrieval: number;
  reportsNotRetrieved: number;
  reportsAssessedForEligibility: number;
  reportsExcludedWithReasons: Record<string, number>;
  studiesIncludedInReview: number;
  snowballingAdded?: number;
}

export interface Prisma2020ValidationResult {
  valid: boolean;
  invariantCount: 13;
  violations: string[];
  derived: {
    totalIdentified: number;
    totalRemovedBeforeScreening: number;
    totalFullTextExcluded: number;
    snowballingAdded: number;
  };
}

function isNonNegativeInt(n: number): boolean {
  return typeof n === 'number' && Number.isInteger(n) && n >= 0;
}

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

export function validatePrisma2020(counts: Prisma2020Counts): Prisma2020ValidationResult {
  const violations: string[] = [];
  const snowballingAdded = counts.snowballingAdded ?? 0;

  const coreFields: Array<[string, number]> = [
    ['identifiedDatabases', counts.identifiedDatabases],
    ['identifiedRegisters', counts.identifiedRegisters],
    ['identifiedOtherMethods', counts.identifiedOtherMethods],
    ['duplicatesRemoved', counts.duplicatesRemoved],
    ['automationIneligible', counts.automationIneligible],
    ['otherRemovedBeforeScreening', counts.otherRemovedBeforeScreening],
    ['recordsScreened', counts.recordsScreened],
    ['recordsExcludedTitleAbstract', counts.recordsExcludedTitleAbstract],
    ['reportsSoughtForRetrieval', counts.reportsSoughtForRetrieval],
    ['reportsNotRetrieved', counts.reportsNotRetrieved],
    ['reportsAssessedForEligibility', counts.reportsAssessedForEligibility],
    ['studiesIncludedInReview', counts.studiesIncludedInReview],
    ['snowballingAdded', snowballingAdded],
  ];

  // Invariant 1: All core counts must be non-negative integers
  for (const [name, val] of coreFields) {
    if (!isNonNegativeInt(val)) {
      violations.push(`INV-01: ${name} must be a non-negative integer (got ${String(val)})`);
    }
  }

  // Invariant 2: Total identified sum (databases+registers vs other methods)
  const dbIdentified = counts.identifiedDatabases + counts.identifiedRegisters;
  const totalIdentified = dbIdentified + counts.identifiedOtherMethods;
  if (!isNonNegativeInt(totalIdentified)) {
    violations.push('INV-02: totalIdentified must be a valid non-negative integer');
  }

  // Invariant 3: Total removed before screening sum
  const totalRemovedBeforeScreening =
    counts.duplicatesRemoved + counts.automationIneligible + counts.otherRemovedBeforeScreening;
  if (!isNonNegativeInt(totalRemovedBeforeScreening)) {
    violations.push('INV-03: totalRemovedBeforeScreening must be a valid non-negative integer');
  }

  // Invariant 4: Removed before screening cannot exceed databases+registers identified
  if (totalRemovedBeforeScreening > dbIdentified) {
    violations.push(
      `INV-04: totalRemovedBeforeScreening (${totalRemovedBeforeScreening}) > dbIdentified (${dbIdentified})`,
    );
  }

  // Invariant 5: Records screened conservation (databases+registers track)
  if (counts.recordsScreened !== dbIdentified - totalRemovedBeforeScreening) {
    violations.push(
      `INV-05: recordsScreened (${counts.recordsScreened}) !== dbIdentified - totalRemovedBeforeScreening (${dbIdentified - totalRemovedBeforeScreening})`,
    );
  }

  // Invariant 6: Excluded at title/abstract cannot exceed screened
  if (counts.recordsExcludedTitleAbstract > counts.recordsScreened) {
    violations.push(
      `INV-06: recordsExcludedTitleAbstract (${counts.recordsExcludedTitleAbstract}) > recordsScreened (${counts.recordsScreened})`,
    );
  }

  // Invariant 7: Reports sought for retrieval conservation
  if (
    counts.reportsSoughtForRetrieval !==
    counts.recordsScreened - counts.recordsExcludedTitleAbstract
  ) {
    violations.push(
      `INV-07: reportsSoughtForRetrieval (${counts.reportsSoughtForRetrieval}) !== recordsScreened - recordsExcludedTitleAbstract (${counts.recordsScreened - counts.recordsExcludedTitleAbstract})`,
    );
  }

  // Invariant 8: Reports not retrieved cannot exceed reports sought
  if (counts.reportsNotRetrieved > counts.reportsSoughtForRetrieval) {
    violations.push(
      `INV-08: reportsNotRetrieved (${counts.reportsNotRetrieved}) > reportsSoughtForRetrieval (${counts.reportsSoughtForRetrieval})`,
    );
  }

  // Invariant 9: Reports assessed for eligibility conservation
  if (
    counts.reportsAssessedForEligibility !==
    counts.reportsSoughtForRetrieval - counts.reportsNotRetrieved
  ) {
    violations.push(
      `INV-09: reportsAssessedForEligibility (${counts.reportsAssessedForEligibility}) !== reportsSoughtForRetrieval - reportsNotRetrieved (${counts.reportsSoughtForRetrieval - counts.reportsNotRetrieved})`,
    );
  }

  // Invariant 10 & 11 & 12: Exclusion reasons validity and full-text conservation
  const reasonEntries = Object.entries(counts.reportsExcludedWithReasons ?? {});
  let totalFullTextExcluded = 0;
  for (const [reason, value] of reasonEntries) {
    if (!reason.trim() || !isNonNegativeInt(value)) {
      violations.push(
        `INV-12: exclusion reason "${reason}" must have a non-empty label and non-negative integer count`,
      );
    } else {
      totalFullTextExcluded += value;
    }
  }

  if (totalFullTextExcluded < 0) {
    violations.push('INV-10: totalFullTextExcluded must be >= 0');
  }

  if (totalFullTextExcluded > counts.reportsAssessedForEligibility) {
    violations.push(
      `INV-11: totalFullTextExcluded (${totalFullTextExcluded}) > reportsAssessedForEligibility (${counts.reportsAssessedForEligibility})`,
    );
  }

  // Invariant 13: Final included studies conservation (including snowballing additions)
  if (snowballingAdded > counts.identifiedOtherMethods) {
    violations.push(
      `INV-13: snowballingAdded (${snowballingAdded}) > identifiedOtherMethods (${counts.identifiedOtherMethods})`,
    );
  }
  const expectedIncluded =
    counts.reportsAssessedForEligibility - totalFullTextExcluded + snowballingAdded;
  if (counts.studiesIncludedInReview !== expectedIncluded) {
    violations.push(
      `INV-13: studiesIncludedInReview (${counts.studiesIncludedInReview}) !== reportsAssessedForEligibility - totalFullTextExcluded + snowballingAdded (${expectedIncluded})`,
    );
  }

  return {
    valid: violations.length === 0,
    invariantCount: 13,
    violations,
    derived: {
      totalIdentified,
      totalRemovedBeforeScreening,
      totalFullTextExcluded,
      snowballingAdded,
    },
  };
}

function drawBox(
  x: number,
  y: number,
  w: number,
  h: number,
  title: string,
  lines: string[],
  fill = '#ffffff',
): string {
  const titleEl = `<text x="${x + 12}" y="${y + 22}" font-family="system-ui, -apple-system, sans-serif" font-size="13" font-weight="600" fill="#111827">${escapeXml(title)}</text>`;
  const textLines = lines
    .map(
      (line, idx) =>
        `<text x="${x + 12}" y="${y + 40 + idx * 16}" font-family="system-ui, -apple-system, sans-serif" font-size="12" fill="#374151">${escapeXml(line)}</text>`,
    )
    .join('\n  ');
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="${fill}" stroke="#1f2937" stroke-width="1.5" />\n  ${titleEl}\n  ${textLines}`;
}

export function renderPrisma2020Svg(
  counts: Prisma2020Counts,
  options?: { title?: string; strict?: boolean },
): string {
  const validation = validatePrisma2020(counts);
  if (options?.strict && !validation.valid) {
    throw new Error(`PRISMA 2020 validation failed: ${validation.violations.join('; ')}`);
  }

  const title = options?.title ?? 'PRISMA 2020 Flow Diagram';
  const reasonLines = Object.entries(counts.reportsExcludedWithReasons ?? {}).map(
    ([reason, n]) => `• ${reason}: n = ${n}`,
  );
  const fullTextBoxHeight = Math.max(84, 52 + reasonLines.length * 16);
  const dbIdentified = counts.identifiedDatabases + counts.identifiedRegisters;
  const totalHeight = 500 + fullTextBoxHeight;

  const elements: string[] = [
    `<defs><marker id="arrow" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto"><polygon points="0 0, 8 3, 0 6" fill="#1f2937" /></marker></defs>`,
    `<rect width="980" height="${totalHeight}" fill="#ffffff" />`,
    `<text x="24" y="30" font-family="system-ui, -apple-system, sans-serif" font-size="16" font-weight="700" fill="#111827">${escapeXml(title)}</text>`,
    `<text x="24" y="48" font-family="system-ui, -apple-system, sans-serif" font-size="11" fill="${validation.valid ? '#166534' : '#b91c1c'}">${validation.valid ? 'PRISMA 2020 Invariants: 13/13 PASS' : `PRISMA 2020 Violations: ${validation.violations.length}`}</text>`,
    drawBox(24, 68, 280, 90, 'Identification (Databases & Registers)', [
      `Databases: n = ${counts.identifiedDatabases}`,
      `Registers: n = ${counts.identifiedRegisters}`,
      `Total: n = ${dbIdentified}`,
    ]),
    drawBox(332, 68, 290, 90, 'Records removed before screening', [
      `• Duplicates removed: n = ${counts.duplicatesRemoved}`,
      `• Marked ineligible: n = ${counts.automationIneligible}`,
      `• Other reasons: n = ${counts.otherRemovedBeforeScreening}`,
    ]),
    drawBox(650, 68, 306, 90, 'Identification (Other Methods)', [
      `Citation chasing & other: n = ${counts.identifiedOtherMethods}`,
      `Snowballing added: n = ${validation.derived.snowballingAdded}`,
    ]),
    `<line x1="304" y1="113" x2="332" y2="113" stroke="#1f2937" stroke-width="1.5" marker-end="url(#arrow)" />`,
    `<line x1="164" y1="158" x2="164" y2="188" stroke="#1f2937" stroke-width="1.5" marker-end="url(#arrow)" />`,
    drawBox(24, 188, 280, 68, 'Records screened', [
      `Title & Abstract: n = ${counts.recordsScreened}`,
    ]),
    drawBox(332, 188, 290, 68, 'Records excluded', [
      `Excluded (T&A): n = ${counts.recordsExcludedTitleAbstract}`,
    ]),
    `<line x1="304" y1="222" x2="332" y2="222" stroke="#1f2937" stroke-width="1.5" marker-end="url(#arrow)" />`,
    `<line x1="164" y1="256" x2="164" y2="286" stroke="#1f2937" stroke-width="1.5" marker-end="url(#arrow)" />`,
    drawBox(24, 286, 280, 68, 'Reports sought for retrieval', [
      `Full texts sought: n = ${counts.reportsSoughtForRetrieval}`,
    ]),
    drawBox(332, 286, 290, 68, 'Reports not retrieved', [
      `Not retrieved: n = ${counts.reportsNotRetrieved}`,
    ]),
    `<line x1="304" y1="320" x2="332" y2="320" stroke="#1f2937" stroke-width="1.5" marker-end="url(#arrow)" />`,
    `<line x1="164" y1="354" x2="164" y2="384" stroke="#1f2937" stroke-width="1.5" marker-end="url(#arrow)" />`,
    drawBox(24, 384, 280, fullTextBoxHeight, 'Reports assessed for eligibility', [
      `Assessed: n = ${counts.reportsAssessedForEligibility}`,
    ]),
    drawBox(332, 384, 290, fullTextBoxHeight, 'Reports excluded', [
      `Total excluded: n = ${validation.derived.totalFullTextExcluded}`,
      ...(reasonLines.length > 0 ? reasonLines : ['• None recorded']),
    ]),
    `<line x1="304" y1="422" x2="332" y2="422" stroke="#1f2937" stroke-width="1.5" marker-end="url(#arrow)" />`,
    `<line x1="164" y1="${384 + fullTextBoxHeight}" x2="164" y2="${414 + fullTextBoxHeight}" stroke="#1f2937" stroke-width="1.5" marker-end="url(#arrow)" />`,
    `<polyline points="803,158 803,${446 + fullTextBoxHeight} 304,${446 + fullTextBoxHeight}" fill="none" stroke="#1f2937" stroke-width="1.5" stroke-dasharray="4 3" marker-end="url(#arrow)" />`,
    drawBox(24, 414 + fullTextBoxHeight, 280, 64, 'Studies included in review', [
      `Included studies: n = ${counts.studiesIncludedInReview}`,
    ], '#f8fafc'),
  ];

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 980 ${totalHeight}" width="980" height="${totalHeight}">\n  ${elements.join('\n  ')}\n</svg>`;
}
