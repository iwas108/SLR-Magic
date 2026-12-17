import {
  APPRAISAL_FIELDS,
  buildSessionMetadata,
  decorateSession,
  normalizePaperRecord,
  resolveProjectName,
} from './sessionMetadata.js';

export function buildExportPaperRecord(paper, poolType) {
  const decisionVal = paper.appraisal.Human_Decision || paper.appraisal.Reviewer_Decision || '';
  const rationaleVal = paper.appraisal.Human_Rationale || paper.appraisal.Reviewer_Reasoning || '';
  const ecVal = paper.appraisal.Human_EC_Trigger || paper.appraisal.Reviewer_EC_Code || '';

  if (poolType === 'CAL_Pool_A') {
    return {
      Paper_ID: paper.Paper_ID,
      Title: paper.standard_metadata.Title || '',
      Year: paper.standard_metadata.Year || '',
      Abstract: paper.standard_metadata.Abstract || '',
      Human_Decision: decisionVal,
      Human_EC_Trigger: ecVal,
      Human_Rationale: rationaleVal,
    };
  }

  const base = paper.rawPaper
    ? { ...paper.rawPaper }
    : { Paper_ID: paper.Paper_ID, ...paper.standard_metadata };
  const flatPaper = { ...base };
  delete flatPaper.Reviewer_Decision;
  delete flatPaper.Reviewer_Reasoning;
  delete flatPaper.Reviewer_Confidence;
  delete flatPaper.Reviewer_EC_Code;
  delete flatPaper.Reviewer_Name;

  flatPaper.Human_Decision = decisionVal;
  flatPaper.Human_Rationale = rationaleVal;
  flatPaper.Human_EC_Trigger = ecVal;

  Object.entries(paper.appraisal).forEach(([key, val]) => {
    if (!APPRAISAL_FIELDS.includes(key)) {
      flatPaper[key] = val;
    }
  });

  return flatPaper;
}

export class InMemorySessionStore {
  constructor() {
    this.config = new Map();
    this.sessions = new Map();
    this.papers = new Map();
    this.pdfBlobs = new Map();
    this.nextSessionId = 1;
  }

  async getConfig(key, defaultValue = null) {
    return this.config.has(key) ? this.config.get(key) : defaultValue;
  }

  async setConfig(key, value) {
    this.config.set(key, value);
  }

  async getSessions() {
    const sessionList = Array.from(this.sessions.values());
    const augmentedSessions = sessionList.map((session) => {
      const papers = Array.from(this.papers.values()).filter((p) => p.sessionId === session.id);
      return decorateSession(session, papers, false);
    });
    return augmentedSessions.sort((a, b) => b.lastModified - a.lastModified);
  }

  async getSession(sessionId) {
    const id = parseInt(sessionId, 10);
    const session = this.sessions.get(id);
    if (!session) return null;
    const papers = Array.from(this.papers.values()).filter((p) => p.sessionId === id);
    return decorateSession(session, papers, true);
  }

  async getPapersForSession(sessionId) {
    const id = parseInt(sessionId, 10);
    return Array.from(this.papers.values()).filter((p) => p.sessionId === id);
  }

  async createSession(filename, papersArray, metadataBlock = {}) {
    const poolType = metadataBlock.pool_type || metadataBlock.poolType || metadataBlock.phase || 'CAL_Pool_A';
    const projectName = resolveProjectName(metadataBlock, filename, '');
    const isV2 = metadataBlock.format === 'slr-review';
    const sessionId = this.nextSessionId++;

    const sessionRecord = {
      id: sessionId,
      projectName,
      poolType,
      exportDate: metadataBlock.export_date || metadataBlock.exportDate || new Date().toISOString(),
      metadata: buildSessionMetadata(filename, projectName, poolType, metadataBlock),
    };
    this.sessions.set(sessionId, sessionRecord);

    papersArray.forEach((paper) => {
      const record = normalizePaperRecord(paper, poolType, sessionId, isV2);
      this.papers.set(`${record.Paper_ID}___${sessionId}`, record);
    });

    return { id: sessionId, projectName, poolType };
  }

  async updateSession(sessionId, updates) {
    const id = parseInt(sessionId, 10);
    const session = this.sessions.get(id);
    if (!session) return null;

    const sessionKeys = ['projectName', 'poolType', 'exportDate'];
    const topUpdates = {};
    const metaUpdates = {};

    Object.entries(updates).forEach(([key, val]) => {
      if (sessionKeys.includes(key)) topUpdates[key] = val;
      else metaUpdates[key] = val;
    });

    const newMetadata = {
      ...session.metadata,
      ...metaUpdates,
      lastModified: Date.now(),
    };

    const updatedSession = {
      ...session,
      ...topUpdates,
      metadata: newMetadata,
    };
    this.sessions.set(id, updatedSession);
    return updatedSession;
  }

  async updatePaperAppraisal(sessionId, paperId, appraisalUpdates) {
    const sId = parseInt(sessionId, 10);
    const key = `${paperId}___${sId}`;
    const paper = this.papers.get(key);
    if (!paper) return null;

    const newAppraisal = { ...paper.appraisal, ...appraisalUpdates };
    paper.appraisal = newAppraisal;
    this.papers.set(key, paper);

    const session = this.sessions.get(sId);
    if (session) {
      session.metadata = { ...session.metadata, lastModified: Date.now() };
      this.sessions.set(sId, session);
    }

    return newAppraisal;
  }

  async deleteSession(sessionId) {
    const id = parseInt(sessionId, 10);
    this.sessions.delete(id);
    for (const [key, paper] of this.papers.entries()) {
      if (paper.sessionId === id) {
        this.papers.delete(key);
      }
    }
    for (const [key, entry] of this.pdfBlobs.entries()) {
      if (entry.sessionId === id) {
        this.pdfBlobs.delete(key);
      }
    }
  }

  async saveSessionPdfBlobs(sessionId, pdfsMap) {
    const sId = parseInt(sessionId, 10);
    if (!pdfsMap || pdfsMap.size === 0) return;
    for (const [paperId, entry] of pdfsMap.entries()) {
      this.pdfBlobs.set(`${paperId}___${sId}`, {
        paperId,
        sessionId: sId,
        fileName: entry.fileName,
        sha256: entry.sha256,
        bytes: entry.bytes,
      });
    }
  }

  async getPaperPdfBlob(sessionId, paperId) {
    const sId = parseInt(sessionId, 10);
    return this.pdfBlobs.get(`${paperId}___${sId}`) || null;
  }

  async getSessionPdfBlobs(sessionId) {
    const sId = parseInt(sessionId, 10);
    const map = new Map();
    for (const entry of this.pdfBlobs.values()) {
      if (entry.sessionId === sId) map.set(entry.paperId, entry);
    }
    return map;
  }

  async updateSessionData(sessionId, newMetadata, newPapersArray) {
    const sId = parseInt(sessionId, 10);
    const session = this.sessions.get(sId);
    if (!session) throw new Error('Session not found');

    const isV2 = newMetadata.format === 'slr-review' || session.metadata?.format === 'slr-review';
    const poolType = newMetadata.pool_type || newMetadata.poolType || newMetadata.phase || session.poolType;
    const projectName = resolveProjectName(newMetadata, session.metadata?.filename, session.projectName);

    const existingPapers = Array.from(this.papers.values()).filter((p) => p.sessionId === sId);
    const existingMap = new Map(existingPapers.map((p) => [p.Paper_ID, p]));
    const newPids = new Set(newPapersArray.map((p) => p.Paper_ID));

    existingPapers.forEach((p) => {
      if (!newPids.has(p.Paper_ID)) {
        this.papers.delete(`${p.Paper_ID}___${sId}`);
        this.pdfBlobs.delete(`${p.Paper_ID}___${sId}`);
      }
    });

    newPapersArray.forEach((paper) => {
      const normalized = normalizePaperRecord(paper, poolType, sId, isV2);
      const existing = existingMap.get(normalized.Paper_ID);
      this.papers.set(`${normalized.Paper_ID}___${sId}`, existing
        ? { ...normalized, appraisal: { ...normalized.appraisal, ...existing.appraisal } }
        : normalized);
    });

    let currentIndex = session.metadata?.currentIndex || 0;
    if (currentIndex >= newPapersArray.length) currentIndex = 0;

    const updatedMetadata = buildSessionMetadata(
      session.metadata?.filename,
      projectName,
      poolType,
      newMetadata,
      { ...session.metadata, currentIndex }
    );

    this.sessions.set(sId, {
      ...session,
      projectName,
      poolType,
      exportDate: newMetadata.export_date || newMetadata.exportDate || session.exportDate,
      metadata: updatedMetadata,
    });
  }

  async exportSession(sessionId, reviewerName) {
    const id = parseInt(sessionId, 10);
    const session = this.sessions.get(id);
    if (!session) throw new Error('Session not found.');

    const papers = Array.from(this.papers.values()).filter((p) => p.sessionId === id);
    const exportedPapers = papers.map((paper) => buildExportPaperRecord(paper, session.poolType));

    const resolvedProjectId = session.metadata?.project_id || session.metadata?.projectId || '';
    const poolType = session.poolType || session.metadata?.pool_type || session.metadata?.poolType || 'CAL_Pool_A';

    const metadata = {
      project_id: resolvedProjectId,
      project_name:
        session.projectName || session.metadata?.project_name || session.metadata?.projectName || 'Unnamed Project',
      research_manifesto: session.metadata?.research_manifesto || session.metadata?.researchManifesto || '',
      research_objective: session.metadata?.research_objective || session.metadata?.researchObjective || '',
      research_questions: session.metadata?.research_questions || session.metadata?.researchQuestions || '',
      quality_assurance_definition:
        session.metadata?.quality_assurance_definition || session.metadata?.qualityAssuranceDefinition || '',
      exclusion_criteria: session.metadata?.exclusion_criteria || session.metadata?.exclusionCriteria || '',
      pool_type: poolType,
      export_date: new Date().toISOString(),
      ec_rules: session.metadata?.ec_rules || session.metadata?.ecRules || [],
      reasoning_template: session.metadata?.reasoning_template || session.metadata?.reasoningTemplate || [],
      ...(session.metadata?.qa_rules || session.metadata?.qaRules
        ? { qa_rules: session.metadata?.qa_rules || session.metadata?.qaRules }
        : {}),
      ...(session.metadata?.extraction_rules || session.metadata?.extractionRules
        ? { extraction_rules: session.metadata?.extraction_rules || session.metadata?.extractionRules }
        : {}),
      ...(reviewerName ? { reviewer_name: reviewerName } : {}),
    };

    return { metadata, papers: exportedPapers };
  }
}

export const memoryStore = new InMemorySessionStore();
