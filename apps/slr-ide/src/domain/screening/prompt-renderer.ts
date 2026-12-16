export function renderStage1UserPrompt(
  template: string,
  record: {
    readonly title: string;
    readonly authors?: string | null;
    readonly year: number | null;
    readonly authorKeywords: string;
    readonly indexTerms: string;
    readonly abstract: string;
  }
): string {
  const keywordsCombined = [
    record.authorKeywords.trim(),
    record.indexTerms.trim(),
  ]
    .filter((s) => s.length > 0)
    .join('; ');
  const safeTitle = record.title.trim() || '(Untitled)';
  const safeAuthors = record.authors?.trim() || 'Unknown';
  const safeYear = record.year !== null ? String(record.year) : 'Not reported';
  const safeAbstract = record.abstract.trim() || '(Abstract missing)';

  return template
    .replaceAll('{{paper_title}}', safeTitle)
    .replaceAll('{{title}}', safeTitle)
    .replaceAll('{{authors}}', safeAuthors)
    .replaceAll('{{paper_year}}', safeYear)
    .replaceAll('{{year}}', safeYear)
    .replaceAll('{{paper_keywords}}', keywordsCombined || 'None')
    .replaceAll('{{paper_abstract}}', safeAbstract)
    .replaceAll('{{abstract}}', safeAbstract);
}

export function renderStage2Or3UserPrompt(
  template: string,
  record: {
    readonly id: string;
    readonly title: string;
  },
  _fullTextLegacy?: string
): string {
  if (template.includes('{{paper_full_text}}')) {
    throw new Error(
      'Prompt template retains {{paper_full_text}}. In M4.1, full text is attached as native PDF and {{paper_full_text}} is forbidden.'
    );
  }
  const safeTitle = record.title.trim() || '(Untitled)';
  return template
    .replaceAll('{{paper_id}}', record.id)
    .replaceAll('{{paper_title}}', safeTitle)
    .replaceAll('{{title}}', safeTitle)
    .replaceAll('{{full_text}}', _fullTextLegacy?.trim() || '(Full text omitted)');
}

export const VALIDATOR_REPAIR_MARKER = '[VALIDATOR REPAIR NOTICE]';

export function isSchemaRepairRequestJson(
  rawRequestJson: string | null | undefined
): boolean {
  return (
    typeof rawRequestJson === 'string' &&
    rawRequestJson.includes(VALIDATOR_REPAIR_MARKER)
  );
}

export function buildStageRepairPrompt(
  stage: 'STAGE_1' | 'STAGE_2' | 'STAGE_3' | 'STAGE_4',
  baseUserPrompt: string,
  validationError: string
): string {
  const stageLabel =
    stage === 'STAGE_1'
      ? 'Stage 1'
      : stage === 'STAGE_2'
        ? 'Stage 2'
        : stage === 'STAGE_3'
          ? 'Stage 3'
          : 'Stage 4';
  return `${baseUserPrompt}\n\n${VALIDATOR_REPAIR_MARKER}: Your previous JSON response failed schema validation with the following error(s): ${validationError}\nReturn ONLY a valid JSON object conforming strictly to the ${stageLabel} schema.`;
}

export function buildStage1RepairPrompt(
  baseUserPrompt: string,
  validationError: string
): string {
  return buildStageRepairPrompt('STAGE_1', baseUserPrompt, validationError);
}
