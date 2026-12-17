import type {
  Stage4Payload,
} from '../coding/types';
import {
  compareMeasurementField,
  computeCategoricalKappa,
  getItemListItems,
  getMultiChoiceCodes,
  getSingleChoiceCode,
  round4,
} from './coding-item-comparison';
import {
  evaluateItemListStrictPair,
  matchItemListBest,
} from './coding-item-matcher';
import type {
  CodingCheckFieldReport,
  CodingCheckReport,
} from './types';

export interface CodebookFieldInput {
  readonly id: string;
  readonly label?: string;
  readonly question?: string;
  readonly section: string;
  readonly type: string;
  readonly codes?: ReadonlyArray<{ readonly code: string; readonly label?: string }>;
}

export interface CodingCheckPairInput {
  readonly recordId: string;
  readonly aiPayload: Stage4Payload;
  readonly humanPayload: Stage4Payload;
}

function evaluateMeasurementField(
  field: CodebookFieldInput,
  pairs: readonly CodingCheckPairInput[]
): { readonly item: CodingCheckFieldReport; readonly corrections: number; readonly agreed: number } {
  const label = field.label ?? field.question ?? field.id;
  const totalPapers = pairs.length;
  let corrections = 0;
  for (const pair of pairs) {
    if (!compareMeasurementField(pair.aiPayload, pair.humanPayload, field.id)) {
      corrections += 1;
    }
  }
  const agreed = totalPapers - corrections;
  const agreementRate = round4(agreed / totalPapers);
  return {
    item: {
      fieldId: field.id,
      fieldLabel: label,
      section: field.section,
      fieldType: field.type,
      doubleCodedCount: totalPapers,
      agreedCount: agreed,
      agreementRate,
      cohensKappa: null,
      correctionsCount: corrections,
      status: corrections === 0 ? 'VERIFIED' : 'NEEDS_REVIEW',
    },
    corrections,
    agreed,
  };
}

function evaluateMultiChoiceField(
  field: CodebookFieldInput,
  pairs: readonly CodingCheckPairInput[]
): { readonly item: CodingCheckFieldReport; readonly corrections: number; readonly agreed: number; readonly evaluated: number } {
  const label = field.label ?? field.question ?? field.id;
  const totalPapers = pairs.length;
  const allowedCodes = (field.codes ?? []).map((c) => c.code);
  let corrections = 0;
  let matchedDecisions = 0;
  const totalDecisions = totalPapers * allowedCodes.length;
  const binaryPairs: Array<{ a: string; b: string }> = [];

  for (const pair of pairs) {
    const aiSet = getMultiChoiceCodes(pair.aiPayload, field.id);
    const humanSet = getMultiChoiceCodes(pair.humanPayload, field.id);
    let paperAgreed = true;
    for (const code of allowedCodes) {
      const inAi = aiSet.has(code);
      const inHuman = humanSet.has(code);
      if (inAi === inHuman) matchedDecisions += 1;
      else paperAgreed = false;
      binaryPairs.push({ a: inAi ? '1' : '0', b: inHuman ? '1' : '0' });
    }
    if (!paperAgreed) corrections += 1;
  }

  const agreementRate = totalDecisions > 0 ? round4(matchedDecisions / totalDecisions) : 1;
  return {
    item: {
      fieldId: field.id,
      fieldLabel: label,
      section: field.section,
      fieldType: field.type,
      doubleCodedCount: totalPapers,
      agreedCount: totalPapers - corrections,
      agreementRate,
      cohensKappa: computeCategoricalKappa(binaryPairs),
      correctionsCount: corrections,
      status: corrections === 0 ? 'VERIFIED' : 'NEEDS_REVIEW',
    },
    corrections,
    agreed: matchedDecisions,
    evaluated: totalDecisions,
  };
}

function evaluateItemListField(
  field: CodebookFieldInput,
  pairs: readonly CodingCheckPairInput[]
): { readonly item: CodingCheckFieldReport; readonly corrections: number; readonly agreed: number; readonly evaluated: number } {
  const label = field.label ?? field.question ?? field.id;
  const totalPapers = pairs.length;
  let corrections = 0;
  let totalUnits = 0;
  let matchedUnits = 0;
  let strictCorrections = 0;
  let strictTotalUnits = 0;
  let strictMatchedUnits = 0;

  for (const pair of pairs) {
    const aiItems = getItemListItems(pair.aiPayload, field.id);
    const humanItems = getItemListItems(pair.humanPayload, field.id);

    const strict = evaluateItemListStrictPair(field.id, aiItems, humanItems);
    strictTotalUnits += strict.totalUnits;
    strictMatchedUnits += strict.matchedUnits;
    if (!strict.paperAgreed) strictCorrections += 1;

    if (aiItems.length === 0 && humanItems.length === 0) {
      totalUnits += 1;
      matchedUnits += 1;
      continue;
    }

    const matches = matchItemListBest(field.id, humanItems, aiItems, pair.humanPayload, pair.aiPayload);
    totalUnits += Math.max(humanItems.length, aiItems.length);
    let paperAgreed = humanItems.length === aiItems.length;
    for (const m of matches) {
      if (m.agreed) {
        matchedUnits += 1;
      } else {
        paperAgreed = false;
      }
    }
    if (!paperAgreed) corrections += 1;
  }

  const agreementRate = round4(matchedUnits / totalUnits);
  const strictAgreementRate = round4(strictMatchedUnits / strictTotalUnits);
  return {
    item: {
      fieldId: field.id,
      fieldLabel: label,
      section: field.section,
      fieldType: field.type,
      doubleCodedCount: totalPapers,
      agreedCount: totalPapers - corrections,
      agreementRate,
      cohensKappa: null,
      correctionsCount: corrections,
      strictAgreedCount: totalPapers - strictCorrections,
      strictAgreementRate,
      strictCorrectionsCount: strictCorrections,
      status: corrections === 0 ? 'VERIFIED' : 'NEEDS_REVIEW',
    },
    corrections,
    agreed: matchedUnits,
    evaluated: totalUnits,
  };
}

function evaluateSingleChoiceField(
  field: CodebookFieldInput,
  pairs: readonly CodingCheckPairInput[]
): { readonly item: CodingCheckFieldReport; readonly corrections: number; readonly agreed: number } {
  const label = field.label ?? field.question ?? field.id;
  const totalPapers = pairs.length;
  let corrections = 0;
  const catPairs: Array<{ a: string; b: string }> = [];

  for (const pair of pairs) {
    const codeAi = getSingleChoiceCode(pair.aiPayload, field.id);
    const codeHuman = getSingleChoiceCode(pair.humanPayload, field.id);
    catPairs.push({ a: codeAi, b: codeHuman });
    if (codeAi !== codeHuman) corrections += 1;
  }

  const agreed = totalPapers - corrections;
  const agreementRate = round4(agreed / totalPapers);
  return {
    item: {
      fieldId: field.id,
      fieldLabel: label,
      section: field.section,
      fieldType: field.type,
      doubleCodedCount: totalPapers,
      agreedCount: agreed,
      agreementRate,
      cohensKappa: computeCategoricalKappa(catPairs),
      correctionsCount: corrections,
      status: corrections === 0 ? 'VERIFIED' : 'NEEDS_REVIEW',
    },
    corrections,
    agreed,
  };
}

export function computeCodingCheckReport(
  fields: readonly CodebookFieldInput[],
  pairs: readonly CodingCheckPairInput[]
): CodingCheckReport {
  const totalPapers = pairs.length;
  const totalFieldInstances = totalPapers * fields.length;

  if (totalPapers === 0 || fields.length === 0) {
    return {
      totalPapers: 0,
      totalFieldInstances: 0,
      totalCorrections: 0,
      percentFieldsCorrected: 0,
      fieldInstanceAgreement: 0,
      overallAgreement: 0,
      items: [],
    };
  }

  let totalCorrections = 0;
  let totalAgreedUnits = 0;
  let totalEvaluatedUnits = 0;
  const items: CodingCheckFieldReport[] = [];

  for (const field of fields) {
    if (field.type === 'measurement') {
      const res = evaluateMeasurementField(field, pairs);
      totalCorrections += res.corrections;
      totalAgreedUnits += res.agreed;
      totalEvaluatedUnits += totalPapers;
      items.push(res.item);
    } else if (field.type === 'multi_choice') {
      const res = evaluateMultiChoiceField(field, pairs);
      totalCorrections += res.corrections;
      totalAgreedUnits += res.agreed;
      totalEvaluatedUnits += res.evaluated;
      items.push(res.item);
    } else if (field.type === 'item_list') {
      const res = evaluateItemListField(field, pairs);
      totalCorrections += res.corrections;
      totalAgreedUnits += res.agreed;
      totalEvaluatedUnits += res.evaluated;
      items.push(res.item);
    } else {
      const res = evaluateSingleChoiceField(field, pairs);
      totalCorrections += res.corrections;
      totalAgreedUnits += res.agreed;
      totalEvaluatedUnits += totalPapers;
      items.push(res.item);
    }
  }

  const percentFieldsCorrected = round4((totalCorrections / totalFieldInstances) * 100);
  const fieldInstanceAgreement = round4((totalFieldInstances - totalCorrections) / totalFieldInstances);
  const overallAgreement =
    totalEvaluatedUnits > 0 ? round4(totalAgreedUnits / totalEvaluatedUnits) : 1;

  return {
    totalPapers,
    totalFieldInstances,
    totalCorrections,
    percentFieldsCorrected,
    fieldInstanceAgreement,
    overallAgreement,
    items,
  };
}
