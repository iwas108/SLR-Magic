// Helper utilities extracted from BlindedReviewForm.jsx for react-refresh compliance

export function parseQADefinition(qaStr) {
  if (!qaStr) return [];
  const lines = qaStr.split('\n');
  const blocks = [];
  let currentBlock = null;

  lines.forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed) return;

    const isNewBlock = /^(?:qa)?\d+[.)\s]/i.test(trimmed) || /^qa\d+/i.test(trimmed);

    if (isNewBlock) {
      if (currentBlock) {
        blocks.push(currentBlock);
      }
      currentBlock = {
        title: trimmed,
        details: [],
      };
    } else if (currentBlock) {
      currentBlock.details.push(trimmed);
    }
  });

  if (currentBlock) {
    blocks.push(currentBlock);
  }

  return blocks;
}

export function parseExclusionCriteria(ecStr) {
  if (!ecStr) return [];
  const lines = ecStr.split('\n');
  const rules = [];
  let currentRule = null;

  lines.forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed) return;

    const isNewRule = /^ec[-_]?\d+/i.test(trimmed);

    if (isNewRule) {
      if (currentRule) {
        rules.push(currentRule);
      }

      const colonIndex = trimmed.indexOf(':');
      let code = '';
      let description = '';

      if (colonIndex !== -1) {
        code = trimmed.substring(0, colonIndex).trim();
        description = trimmed.substring(colonIndex + 1).trim();
      } else {
        const match = trimmed.match(/^(ec[-_]?\d+(?:\s*\([^)]+\))?)/i);
        if (match) {
          code = match[1].trim();
          description = trimmed.substring(code.length).trim();
        } else {
          code = trimmed;
          description = '';
        }
      }

      currentRule = { code, description };
    } else if (currentRule) {
      currentRule.description = currentRule.description
        ? `${currentRule.description} ${trimmed}`
        : trimmed;
    }
  });

  if (currentRule) {
    rules.push(currentRule);
  }

  return rules;
}
