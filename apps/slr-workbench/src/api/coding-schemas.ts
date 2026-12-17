import { z } from 'zod';

export const QUOTE_VERIFIED_VALUES = [
  'EXACT',
  'FUZZY',
  'ELLIPSIS',
  'NORMALISED',
  'TABLE_CELLS',
  'NOT_REQUIRED',
  'UNVERIFIED',
  'CHECK_IN_PDF_VISUAL',
] as const;

const nullishStr = () => z.string().nullish().transform((v) => (v === null ? undefined : v));
const nullishScalarValue = () =>
  z.union([z.string(), z.number(), z.boolean()]).nullish().transform((v) => (v === null ? undefined : v));
const nullishBool = () => z.boolean().nullish().transform((v) => (v === null ? undefined : v));
const nullishNum = () => z.number().nullish().transform((v) => (v === null ? undefined : v));
const nullishStrArray = () => z.array(z.string()).nullish().transform((v) => (v === null ? undefined : v));
const nullishConfidence = () =>
  z.enum(['HIGH', 'MEDIUM', 'LOW']).nullish().transform((v) => (v === null ? undefined : v));
const nullishQuoteVerified = () =>
  z.enum(QUOTE_VERIFIED_VALUES).nullish().transform((v) => (v === null ? undefined : v));

const Stage4EvidenceSchema = z.object({
  id: z.string(),
  quote: z.string(),
  location: z.string(),
  quote_verified: nullishQuoteVerified(),
  page: z.number().nullable().optional(),
  similarity: nullishNum(),
});

const Stage4FieldEntrySchema = z.union([
  z.object({
    codes: z.array(z.string()),
    other_text: nullishStr(),
    evidence_ids: nullishStrArray(),
    confidence: nullishConfidence(),
    needs_review: nullishBool(),
    note: nullishStr(),
    notes: nullishStr(),
  }),
  z.object({
    status: z.enum(['CODED', 'NR']),
    items: z.array(z.record(z.unknown())).nullish().transform((v) => (v === null ? undefined : v)),
    value: nullishScalarValue(),
    unit: nullishStr(),
    single_run: nullishBool(),
    location: nullishStr(),
    evidence_text: nullishStr(),
    evidence_ids: nullishStrArray(),
    confidence: nullishConfidence(),
    needs_review: nullishBool(),
    note: nullishStr(),
    notes: nullishStr(),
  }).passthrough(),
]);

export const Stage4PayloadSchema = z.object({
  evidence: z.array(Stage4EvidenceSchema),
  fields: z.record(Stage4FieldEntrySchema),
});

export const PostCodingActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('review'),
    recordId: z.string().min(1),
    payload: Stage4PayloadSchema,
    reviewerId: z.string().default('human_reviewer'),
    protocolVersionId: z.string().optional(),
    notes: z.record(z.string()).optional(),
    studyStatus: z.enum(['IN_REVIEW', 'VERIFIED']).optional(),
    requireNotesOnChanges: z.boolean().optional(),
    rejectIncomplete: z.boolean().optional(),
    codingRole: z.enum(['FULL_REVIEW', 'BLIND_CORE_CHECK']).optional(),
    importedFromJson: z
      .object({
        sha256: z.string().min(1),
      })
      .optional(),
  }),
  z.object({
    action: z.literal('amend'),
    fromProtocolVersion: z.string().min(1),
    toProtocolVersion: z.string().min(1),
    fieldId: z.string().min(1),
    fromCode: z.string().min(1),
    newCode: z.string().min(1),
    newLabel: z.string().min(1),
    rationale: z.string().min(1),
    matchOtherTexts: z.array(z.string()).optional(),
  }),
]);

export type PostCodingActionInput = z.infer<typeof PostCodingActionSchema>;

export interface CodingValidationIssueDto {
  readonly path: string;
  readonly label: string;
  readonly message: string;
}

function getAtPath(root: unknown, path: readonly (string | number)[]): unknown {
  let curr: unknown = root;
  for (const seg of path) {
    if (curr === null || curr === undefined || typeof curr !== 'object') return undefined;
    curr = (curr as Record<string | number, unknown>)[seg];
  }
  return curr;
}

function unwrapUnionIssues(
  issue: Extract<z.ZodIssue, { readonly code: 'invalid_union' }>,
  rawBody: unknown
): readonly z.ZodIssue[] {
  const rawVal = getAtPath(rawBody, issue.path);
  if (rawVal && typeof rawVal === 'object' && !Array.isArray(rawVal)) {
    if ('codes' in rawVal && issue.unionErrors[0]) return issue.unionErrors[0].issues;
    if (('status' in rawVal || 'items' in rawVal || 'value' in rawVal) && issue.unionErrors[1]) {
      return issue.unionErrors[1].issues;
    }
  }
  const branches = issue.unionErrors.filter((e) => e.issues.length > 0);
  if (branches.length === 0) return [issue];
  branches.sort((a, b) => a.issues.length - b.issues.length);
  return branches[0]!.issues;
}

function flattenIssues(issues: readonly z.ZodIssue[], rawBody: unknown): z.ZodIssue[] {
  const out: z.ZodIssue[] = [];
  for (const issue of issues) {
    if (issue.code === 'invalid_union') {
      out.push(...flattenIssues(unwrapUnionIssues(issue, rawBody), rawBody));
    } else {
      out.push(issue);
    }
  }
  return out;
}

function formatIssueLabel(path: readonly (string | number)[], rawBody: unknown): string {
  if (path[0] === 'payload' && path[1] === 'evidence' && typeof path[2] === 'number') {
    const idx = path[2];
    const evObj = getAtPath(rawBody, ['payload', 'evidence', idx]);
    const evId = evObj && typeof evObj === 'object' && typeof (evObj as { id?: unknown }).id === 'string'
      ? (evObj as { id: string }).id.trim()
      : '';
    const rest = path.slice(3).join('.');
    return `Evidence #${idx + 1}${evId ? ` (${evId})` : ''}${rest ? ` · ${rest}` : ''}`;
  }
  if (path[0] === 'payload' && path[1] === 'fields' && typeof path[2] === 'string') {
    const fieldId = path[2];
    if (path[3] === 'items' && typeof path[4] === 'number') {
      const rest = path.slice(5).join('.');
      return `${fieldId} row ${path[4] + 1}${rest ? ` · ${rest}` : ''}`;
    }
    const rest = path.slice(3).join('.');
    return `${fieldId}${rest ? ` · ${rest}` : ''}`;
  }
  return path.join('.') || 'request';
}

export function formatPostCodingZodError(
  error: z.ZodError,
  rawBody: unknown
): {
  readonly message: string;
  readonly issues: readonly CodingValidationIssueDto[];
} {
  const flat = flattenIssues(error.issues, rawBody);
  const issues: CodingValidationIssueDto[] = flat.map((issue) => ({
    path: issue.path.join('.'),
    label: formatIssueLabel(issue.path, rawBody),
    message: issue.message,
  }));
  const top = issues.slice(0, 3).map((i) => `${i.label}: ${i.message}`).join('; ');
  const extra = issues.length > 3 ? ` (+${issues.length - 3} more)` : '';
  return {
    message: issues.length > 0 ? `Cannot save coding: ${top}${extra}` : 'Invalid request body',
    issues,
  };
}
