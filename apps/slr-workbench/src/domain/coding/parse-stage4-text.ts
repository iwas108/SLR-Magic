import { err, ok, type Result } from '@/domain/shared/result';
import {
  isStage4FieldItemList,
  type Stage4EvidenceItem,
  type Stage4FieldEntry,
  type Stage4Payload,
} from './types';
import type { CodebookDef } from './validate';

export interface Stage4ImportSummary {
  readonly recognizedFieldCount: number;
  readonly totalCodebookFields: number;
  readonly unknownFieldIds: readonly string[];
  readonly missingFieldIds: readonly string[];
  readonly evidenceCount: number;
  readonly itemCountsByField: Readonly<Record<string, number>>;
}

function stripEvidenceVerificationFields(item: Record<string, unknown>): Stage4EvidenceItem {
  const rest: Record<string, unknown> = { ...item };
  delete rest.quote_verified;
  delete rest.page;
  delete rest.similarity;
  return rest as unknown as Stage4EvidenceItem;
}

export function parseStage4PayloadText(rawResponseText: string): Result<Stage4Payload> {
  const stripped = rawResponseText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(stripped);
  } catch (e: unknown) {
    return err('VALIDATION_ERROR', `Failed to parse Stage 4 JSON: ${(e as Error).message}`);
  }

  if (!parsedJson || typeof parsedJson !== 'object' || Array.isArray(parsedJson)) {
    return err('VALIDATION_ERROR', 'Stage 4 response must be a JSON object.');
  }

  const rawObj = parsedJson as Record<string, unknown>;
  if (!rawObj.fields || typeof rawObj.fields !== 'object' || Array.isArray(rawObj.fields)) {
    return err('VALIDATION_ERROR', 'Stage 4 payload must contain a "fields" object.');
  }

  const rawEvList = rawObj.evidence === undefined ? [] : rawObj.evidence;
  if (!Array.isArray(rawEvList)) {
    return err('VALIDATION_ERROR', 'Stage 4 payload "evidence" must be an array.');
  }

  const cleanedEvidence: Stage4EvidenceItem[] = [];
  for (const item of rawEvList) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return err('VALIDATION_ERROR', 'Each evidence entry must be a JSON object.');
    }
    cleanedEvidence.push(stripEvidenceVerificationFields(item as Record<string, unknown>));
  }

  return ok({
    evidence: cleanedEvidence,
    fields: rawObj.fields as Record<string, Stage4FieldEntry>,
  });
}

export function checkStage4PayloadStructure(payload: Stage4Payload): readonly string[] {
  const errors: string[] = [];
  const seenIds = new Set<string>();

  payload.evidence.forEach((ev, idx) => {
    const id = typeof ev.id === 'string' ? ev.id.trim() : '';
    const quote = typeof ev.quote === 'string' ? ev.quote.trim() : '';
    const location = typeof ev.location === 'string' ? ev.location.trim() : '';
    if (!id || !quote || !location) {
      errors.push(
        `Evidence entry #${idx + 1} must have non-empty string "id", "quote", and "location".`
      );
    } else if (seenIds.has(id)) {
      errors.push(`Duplicate evidence id "${id}".`);
    } else {
      seenIds.add(id);
    }
  });

  for (const [fieldId, entry] of Object.entries(payload.fields)) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      errors.push(`Field "${fieldId}" must be a JSON object.`);
      continue;
    }
    if (isStage4FieldItemList(entry)) {
      entry.items.forEach((item, idx) => {
        const itemEids = Array.isArray(item.evidence_ids) ? item.evidence_ids : [];
        for (const eid of itemEids) {
          if (typeof eid !== 'string' || !seenIds.has(eid)) {
            errors.push(
              `Field "${fieldId}" row ${idx + 1} references unknown evidence id "${String(eid)}".`
            );
          }
        }
      });
    } else {
      const eids = Array.isArray(entry.evidence_ids) ? entry.evidence_ids : [];
      for (const eid of eids) {
        if (typeof eid !== 'string' || !seenIds.has(eid)) {
          errors.push(`Field "${fieldId}" references unknown evidence id "${String(eid)}".`);
        }
      }
    }
  }

  return errors;
}

export function summarizeStage4Import(
  payload: Stage4Payload,
  codebook: CodebookDef
): Stage4ImportSummary {
  const codebookFields = codebook.fields;
  const codebookIds = new Set(codebookFields.map((f) => f.id));
  const payloadKeys = Object.keys(payload.fields);

  const unknownFieldIds = payloadKeys.filter((k) => !codebookIds.has(k));
  const missingFieldIds = codebookFields
    .map((f) => f.id)
    .filter((id) => !(id in payload.fields));
  const recognizedFieldCount = codebookFields.length - missingFieldIds.length;

  const itemCountsByField: Record<string, number> = {};
  for (const fieldDef of codebookFields) {
    if (fieldDef.type === 'item_list') {
      const entry = payload.fields[fieldDef.id];
      if (entry && isStage4FieldItemList(entry)) {
        itemCountsByField[fieldDef.id] = entry.items.length;
      }
    }
  }

  return {
    recognizedFieldCount,
    totalCodebookFields: codebookFields.length,
    unknownFieldIds,
    missingFieldIds,
    evidenceCount: payload.evidence.length,
    itemCountsByField,
  };
}

export function countDraftContent(payload: Stage4Payload): {
  readonly codedFieldCount: number;
  readonly evidenceCount: number;
} {
  let codedFieldCount = 0;
  for (const entry of Object.values(payload.fields)) {
    if (!entry || typeof entry !== 'object') continue;
    if (isStage4FieldItemList(entry)) {
      if (entry.status === 'NR' || entry.items.length > 0) codedFieldCount += 1;
    } else if ('codes' in entry && Array.isArray(entry.codes)) {
      if (entry.codes.length > 0) codedFieldCount += 1;
    } else if ('status' in entry || 'value' in entry) {
      const rec = entry as unknown as Record<string, unknown>;
      const val = rec.value;
      const hasScalar =
        typeof val === 'boolean' ||
        (typeof val === 'number' && Number.isFinite(val)) ||
        (typeof val === 'string' && val.trim().length > 0);
      const hasCustomSubfield = Object.entries(rec).some(
        ([k, v]) =>
          !['status', 'value', 'unit', 'single_run', 'location', 'evidence_ids', 'evidence_text', 'confidence', 'needs_review', 'note', 'notes'].includes(k) &&
          (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v.trim().length > 0))
      );
      if (rec.status === 'NR' || hasScalar || Boolean(rec.single_run) || hasCustomSubfield) {
        codedFieldCount += 1;
      }
    }
  }
  return {
    codedFieldCount,
    evidenceCount: payload.evidence.length,
  };
}

export function buildCleanStage4ExportPayload(payload: Stage4Payload): Stage4Payload {
  return {
    evidence: payload.evidence.map((item) =>
      stripEvidenceVerificationFields(item as unknown as Record<string, unknown>)
    ),
    fields: payload.fields,
  };
}

export function serializeStage4PayloadForExport(payload: Stage4Payload): string {
  return `${JSON.stringify(buildCleanStage4ExportPayload(payload), null, 2)}\n`;
}

export function buildCodingJsonFileName(recordId: string): string {
  const shortId = recordId.slice(-8).replace(/[^A-Za-z0-9_-]/g, '');
  return `coding-${shortId || 'record'}.json`;
}
