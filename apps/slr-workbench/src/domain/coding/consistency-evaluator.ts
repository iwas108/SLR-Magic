function stripQuotes(raw: string): string {
  return raw.trim().replace(/^['"]|['"]$/g, '');
}

function parseListLiteral(raw: string): readonly string[] {
  const cleaned = raw.trim().replace(/^[[(]\s*/, '').replace(/\s*[\])]$/, '');
  if (!cleaned) return [];
  return cleaned.split(',').map((item) => stripQuotes(item.trim()));
}

function evaluateAtom(
  atomStr: string,
  fieldValues: Readonly<Record<string, readonly string[]>>
): boolean {
  const trimmed = atomStr.trim();
  if (trimmed.length === 0) return true;

  if (trimmed.includes(' in ')) {
    const parts = trimmed.split(' in ').map((s) => s.trim());
    const leftPart = parts[0]!;
    const rightPart = parts[1]!;
    if (rightPart.startsWith('[') || rightPart.startsWith('(')) {
      const fieldCodes = fieldValues[leftPart] ?? [];
      const allowedList = parseListLiteral(rightPart);
      return fieldCodes.some((code: string) => allowedList.includes(code));
    }
    const targetCode = stripQuotes(leftPart);
    const targetField = stripQuotes(rightPart);
    const fieldCodes = fieldValues[targetField] ?? [];
    return fieldCodes.includes(targetCode);
  }

  if (trimmed.includes('!=')) {
    const parts = trimmed.split('!=').map((s) => s.trim());
    const fieldName = parts[0]!;
    const rawTarget = parts[1]!;
    const targetCode = stripQuotes(rawTarget);
    const fieldCodes = fieldValues[fieldName] ?? [];
    return !fieldCodes.includes(targetCode);
  }

  if (trimmed.includes('==')) {
    const parts = trimmed.split('==').map((s) => s.trim());
    const fieldName = parts[0]!;
    const rawTarget = parts[1]!;
    const targetCode = stripQuotes(rawTarget);
    const fieldCodes = fieldValues[fieldName] ?? [];
    return fieldCodes.includes(targetCode);
  }

  const directCodes = fieldValues[trimmed] ?? [];
  return directCodes.length > 0 && !directCodes.includes('NR') && !directCodes.includes('NA');
}

function evaluateClause(
  clauseStr: string,
  fieldValues: Readonly<Record<string, readonly string[]>>
): boolean {
  if (clauseStr.includes(' or ')) {
    const disjuncts = clauseStr.split(' or ');
    return disjuncts.some((d) => evaluateClause(d, fieldValues));
  }
  if (clauseStr.includes(' and ')) {
    const conjuncts = clauseStr.split(' and ');
    return conjuncts.every((c) => evaluateAtom(c, fieldValues));
  }
  return evaluateAtom(clauseStr, fieldValues);
}

export function evaluateConsistencyRule(
  ruleStr: string,
  fieldValues: Readonly<Record<string, readonly string[]>>
): boolean {
  const trimmed = ruleStr.trim();
  if (!trimmed) return true;

  if (trimmed.includes('<->')) {
    const parts = trimmed.split('<->').map((p) => p.trim());
    const left = evaluateClause(parts[0]!, fieldValues);
    const right = evaluateClause(parts[1]!, fieldValues);
    return left === right;
  }

  if (trimmed.includes('->')) {
    const parts = trimmed.split('->').map((p) => p.trim());
    const premise = evaluateClause(parts[0]!, fieldValues);
    const conclusion = evaluateClause(parts[1]!, fieldValues);
    return !premise || conclusion;
  }

  return evaluateClause(trimmed, fieldValues);
}
