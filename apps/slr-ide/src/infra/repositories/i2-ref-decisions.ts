import type Database from 'better-sqlite3';

export function insertReferenceDecisions(
  v2Db: Database.Database,
  newProjectId: string,
  overlappingCrs: ReadonlyMap<string, { v1CrsId: string; v2RecId: string; localPdfPath: string | null }>,
  s1Map: ReadonlyMap<string, Record<string, unknown>>,
  manualMap: ReadonlyMap<string, Record<string, unknown>>,
  s2Map: ReadonlyMap<string, Record<string, unknown>>,
  s3Map: ReadonlyMap<string, Record<string, unknown>>,
  codeMap: ReadonlyMap<string, string | null>,
  ulidFn: () => string,
  now: string
): { refS1: number; refS2: number; refS3: number } {
  const insertRefDecisionStmt = v2Db.prepare(
    'INSERT INTO reference_decisions (id, project_id, record_id, source_label, stage, decision, exclusion_code, disagreement_label, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );

  let refS1 = 0;
  let refS2 = 0;
  let refS3 = 0;

  for (const [crsPaperId, matchInfo] of overlappingCrs.entries()) {
    const v2RecId = matchInfo.v2RecId;

    const s1 = s1Map.get(crsPaperId);
    const man = manualMap.get(crsPaperId);
    let s1Dec = s1 ? (s1['decision'] as string) : 'EXCLUDE';
    let s1Code = s1 ? (s1['exclusion_code'] as string) : null;
    let s1Rat = s1 ? (s1['rationale'] as string) : '';
    if (man) {
      s1Dec = man['decision'] === 'INCLUDE' ? 'INCLUDE' : 'EXCLUDE';
      s1Code = (man['ec_trigger'] as string) || s1Code;
      s1Rat = (man['rationale'] as string) || s1Rat;
    }
    const v2S1Code = s1Code ? codeMap.get(`S1 ${s1Code}`) ?? s1Code : null;
    insertRefDecisionStmt.run(
      ulidFn(),
      newProjectId,
      v2RecId,
      man ? 'v1_manual_override' : 'v1_ai',
      'STAGE_1',
      s1Dec === 'INCLUDE' ? 'INCLUDE' : 'EXCLUDE',
      v2S1Code,
      null,
      `v1 code: ${s1Code || 'NONE'}; rationale: ${s1Rat || ''}`,
      now
    );
    refS1 += 1;

    const s2 = s2Map.get(crsPaperId);
    if (s2) {
      const s2Dec = (s2['decision'] as string) === 'INCLUDE' ? 'INCLUDE' : 'EXCLUDE';
      const s2Code = (s2['exclusion_code'] as string) || null;
      const v2S2Code = s2Code ? codeMap.get(`S2 ${s2Code}`) ?? s2Code : null;
      insertRefDecisionStmt.run(
        ulidFn(),
        newProjectId,
        v2RecId,
        'v1_ai',
        'STAGE_2',
        s2Dec,
        v2S2Code,
        null,
        `v1 code: ${s2Code || 'NONE'}; rationale: ${(s2['rationale'] as string) || ''}`,
        now
      );
      refS2 += 1;
    }

    const s3 = s3Map.get(crsPaperId);
    if (s3) {
      const s3Dec = (s3['decision'] as string) === 'EXCLUDE' ? 'EXCLUDE' : 'PASS';
      const s3Code = (s3['exclusion_code'] as string) || null;
      insertRefDecisionStmt.run(
        ulidFn(),
        newProjectId,
        v2RecId,
        'v1_ai',
        'STAGE_3',
        s3Dec,
        s3Code,
        null,
        `v1 QA total: ${s3['qa_total']}; band: ${s3['qa_band']}`,
        now
      );
      refS3 += 1;
    }
  }

  return { refS1, refS2, refS3 };
}
