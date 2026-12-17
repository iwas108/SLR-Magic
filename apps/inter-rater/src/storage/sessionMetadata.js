import { countCompletedPapers } from './completionCounter.js';

export const STANDARD_METADATA_KEYS = [
  'Title', 'Abstract', 'Authors', 'Year', 'DOI', 'PDF_Link',
  'Import_Source', 'Source', 'Import_Date', 'DOI_Link', 'Link',
  'Publisher', 'Conference name', 'PDF_Base64',
];

export const APPRAISAL_FIELDS = [
  'Human_Decision', 'Human_EC_Trigger', 'Human_Rationale', 'Reviewer_Name',
  'Reviewer_Decision', 'Reviewer_EC_Code', 'Reviewer_Reasoning', 'Reviewer_Confidence',
  'Human_QA_Scores', 'Extracted', 'Verified_Quotes', 'Included_Criteria_Checks',
];

export function resolveProjectName(metadataBlock, filename, fallbackName) {
  return (
    metadataBlock.project_name ||
    metadataBlock.projectName ||
    metadataBlock.Project_Name ||
    metadataBlock['Project Name'] ||
    (metadataBlock.protocol?.domainContext
      ? `${metadataBlock.protocol.domainContext} (v${metadataBlock.protocol.version || '1.0.0'})`
      : '') ||
    fallbackName ||
    (filename ? filename.replace(/\.[^/.]+$/, '') : 'Unnamed Project')
  );
}

export function buildSessionMetadata(filename, projectName, poolType, metadataBlock, existing = {}) {
  const isV2 = metadataBlock.format === 'slr-review';
  return {
    ...existing,
    filename: filename || existing.filename || 'session.slr-review',
    reviewerName: '',
    format: metadataBlock.format || existing.format || 'legacy-slr',
    schemaVersion: metadataBlock.schemaVersion || existing.schemaVersion || '',
    projectId: metadataBlock.projectId || metadataBlock.project_id || existing.projectId || '',
    project_id: metadataBlock.project_id || metadataBlock.projectId || existing.project_id || '',
    project_name: projectName,
    pool_type: poolType,
    stage: metadataBlock.stage ?? existing.stage ?? null,
    reviewerSlotId: metadataBlock.reviewerSlotId || existing.reviewerSlotId || '',
    protocol: metadataBlock.protocol || existing.protocol || null,
    originalBundle: metadataBlock.originalBundle || existing.originalBundle || null,
    sha256Verified: metadataBlock.sha256Verified ?? existing.sha256Verified ?? false,
    distributionScope: metadataBlock.distributionScope || existing.distributionScope || 'PUBLICATION_SAFE',
    hasEmbeddedPdfs: Boolean(metadataBlock.hasEmbeddedPdfs ?? existing.hasEmbeddedPdfs),
    embeddedPdfCount: Number(metadataBlock.embeddedPdfCount ?? existing.embeddedPdfCount ?? 0),
    qa_thresholds: metadataBlock.qa_thresholds || existing.qa_thresholds || null,
    codebook_fields: metadataBlock.codebook_fields || existing.codebook_fields || [],
    research_questions_v2: metadataBlock.research_questions || existing.research_questions_v2 || [],
    inclusion_criteria: metadataBlock.inclusion_criteria || existing.inclusion_criteria || [],
    status: existing.status || 'in-progress',
    currentIndex: existing.currentIndex || 0,
    lastModified: Date.now(),
    importedAt: existing.importedAt || Date.now(),
    research_manifesto: metadataBlock.research_manifesto || metadataBlock.researchManifesto || '',
    research_objective: metadataBlock.research_objective || metadataBlock.researchObjective || '',
    research_questions: metadataBlock.research_questions || metadataBlock.researchQuestions || '',
    quality_assurance_definition:
      metadataBlock.quality_assurance_definition || metadataBlock.qualityAssuranceDefinition || '',
    exclusion_criteria: metadataBlock.exclusion_criteria || metadataBlock.exclusionCriteria || '',
    ec_rules: metadataBlock.ec_rules || metadataBlock.ecRules || [],
    reasoning_template:
      metadataBlock.reasoning_template ||
      metadataBlock.reasoningTemplate ||
      existing.reasoning_template ||
      [],
    qa_rules: metadataBlock.qa_rules || metadataBlock.qaRules || [],
    extraction_rules: metadataBlock.extraction_rules || metadataBlock.extractionRules || [],
    ...(isV2 ? { isV2: true } : {}),
  };
}

export function normalizePaperRecord(paper, poolType, sessionId, isV2) {
  const cleanPaper = { ...paper };
  if (!isV2 && poolType === 'CAL_Pool_A') {
    const allowedKeys = [
      'Paper_ID', 'Title', 'Year', 'Abstract',
      'Human_Decision', 'Human_EC_Trigger', 'Human_Rationale',
    ];
    Object.keys(cleanPaper).forEach((k) => {
      if (!allowedKeys.includes(k)) {
        delete cleanPaper[k];
      }
    });
  }

  const standard_metadata = {};
  const appraisal = {
    Human_Decision: cleanPaper.Human_Decision || cleanPaper.Reviewer_Decision || '',
    Human_Rationale: cleanPaper.Human_Rationale || cleanPaper.Reviewer_Reasoning || '',
    Human_EC_Trigger: cleanPaper.Human_EC_Trigger || cleanPaper.Reviewer_EC_Code || '',
    ...(cleanPaper.Human_QA_Scores ? { Human_QA_Scores: cleanPaper.Human_QA_Scores } : {}),
    ...(cleanPaper.Extracted ? { Extracted: cleanPaper.Extracted } : {}),
    ...(cleanPaper.Verified_Quotes ? { Verified_Quotes: cleanPaper.Verified_Quotes } : {}),
    ...(cleanPaper.Included_Criteria_Checks
      ? { Included_Criteria_Checks: cleanPaper.Included_Criteria_Checks }
      : {}),
  };

  Object.entries(cleanPaper).forEach(([key, val]) => {
    if (key === 'Paper_ID') return;
    if (STANDARD_METADATA_KEYS.includes(key) || (!APPRAISAL_FIELDS.includes(key) && typeof val !== 'object')) {
      standard_metadata[key] = val;
    } else if (APPRAISAL_FIELDS.includes(key)) {
      if (key === 'Human_Decision' || key === 'Reviewer_Decision') {
        appraisal.Human_Decision = val || appraisal.Human_Decision;
      } else if (key === 'Human_Rationale' || key === 'Reviewer_Reasoning') {
        appraisal.Human_Rationale = val || appraisal.Human_Rationale;
      } else if (key === 'Human_EC_Trigger' || key === 'Reviewer_EC_Code') {
        appraisal.Human_EC_Trigger = val || appraisal.Human_EC_Trigger;
      } else if (val !== undefined) {
        appraisal[key] = val;
      }
    } else {
      appraisal[key] = val;
    }
  });

  return {
    Paper_ID: cleanPaper.Paper_ID,
    sessionId,
    standard_metadata,
    appraisal,
    rawPaper: cleanPaper,
  };
}

export function decorateSession(session, papers, includePapers = false) {
  const base = {
    ...session,
    projectName: session.projectName || session.metadata?.project_name || session.metadata?.projectName || 'Unnamed Project',
    poolType: session.poolType || session.metadata?.pool_type || session.metadata?.poolType || 'CAL_Pool_A',
    filename: session.metadata?.filename || `session_${session.id}.slr-review`,
    reviewerName: '',
    status: session.metadata?.status || 'in-progress',
    lastModified: session.metadata?.lastModified || Date.now(),
    importedAt: session.metadata?.importedAt || Date.now(),
    currentIndex: session.metadata?.currentIndex || 0,
  };

  if (includePapers) {
    return { ...base, papers };
  }
  return {
    ...base,
    totalPapers: papers.length,
    completedPapers: countCompletedPapers(papers, base),
  };
}
