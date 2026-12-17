import {
  buildSessionMetadata,
  decorateSession,
  normalizePaperRecord,
  resolveProjectName,
} from './storage/sessionMetadata.js';
import { InMemorySessionStore, memoryStore } from './storage/inMemorySessionStore.js';
import { db, disableIndexedDB, getDb, isIndexedDBAvailable } from './storage/indexedDbEngine.js';

export { InMemorySessionStore, memoryStore, isIndexedDBAvailable, getDb, db };

const FALLBACK = Symbol('FALLBACK');

function isQuotaExceededError(error) {
  return Boolean(
    error &&
      (error.name === 'QuotaExceededError' ||
        error.inner?.name === 'QuotaExceededError' ||
        error.code === 22)
  );
}

async function withDbFallback(dbAction, fallbackAction) {
  const database = getDb();
  if (database) {
    try {
      const result = await dbAction(database);
      if (result !== FALLBACK) return result;
    } catch (error) {
      if (isQuotaExceededError(error)) {
        throw error;
      }
      disableIndexedDB(error);
    }
  }
  return fallbackAction();
}

export const StorageService = {
  getConfig: (key, defaultValue = null) =>
    withDbFallback(
      async (database) => {
        const record = await database.config.get(key);
        return record ? record.value : defaultValue;
      },
      () => memoryStore.getConfig(key, defaultValue)
    ),

  setConfig: (key, value) =>
    withDbFallback(
      async (database) => {
        await database.config.put({ key, value });
      },
      () => memoryStore.setConfig(key, value)
    ),

  getSessions: () =>
    withDbFallback(
      async (database) => {
        const sessions = await database.sessions.toArray();
        const augmentedSessions = await Promise.all(
          sessions.map(async (session) => {
            const papers = await database.papers.where({ sessionId: session.id }).toArray();
            return decorateSession(session, papers, false);
          })
        );
        return augmentedSessions.sort((a, b) => b.lastModified - a.lastModified);
      },
      () => memoryStore.getSessions()
    ),

  getSession: (sessionId) =>
    withDbFallback(
      async (database) => {
        const id = parseInt(sessionId, 10);
        const session = await database.sessions.get(id);
        if (!session) return FALLBACK;
        const papers = await database.papers.where({ sessionId: id }).toArray();
        return decorateSession(session, papers, true);
      },
      () => memoryStore.getSession(sessionId)
    ),

  getPapersForSession: (sessionId) =>
    withDbFallback(
      (database) => database.papers.where({ sessionId: parseInt(sessionId, 10) }).toArray(),
      () => memoryStore.getPapersForSession(sessionId)
    ),

  createSession: (filename, papersArray, metadataBlock = {}) =>
    withDbFallback(
      async (database) => {
        const poolType = metadataBlock.pool_type || metadataBlock.poolType || metadataBlock.phase || 'CAL_Pool_A';
        const projectName = resolveProjectName(metadataBlock, filename, '');
        const isV2 = metadataBlock.format === 'slr-review';
        let sessionId;
        await database.transaction('rw', [database.sessions, database.papers], async () => {
          sessionId = await database.sessions.add({
            projectName,
            poolType,
            exportDate: metadataBlock.export_date || metadataBlock.exportDate || new Date().toISOString(),
            metadata: buildSessionMetadata(filename, projectName, poolType, metadataBlock),
          });
          await database.papers.bulkAdd(
            papersArray.map((paper) => normalizePaperRecord(paper, poolType, sessionId, isV2))
          );
        });
        return { id: sessionId, projectName, poolType };
      },
      () => memoryStore.createSession(filename, papersArray, metadataBlock)
    ),

  updateSession: (sessionId, updates) =>
    withDbFallback(
      async (database) => {
        const id = parseInt(sessionId, 10);
        const session = await database.sessions.get(id);
        if (!session) return FALLBACK;
        const sessionKeys = ['projectName', 'poolType', 'exportDate'];
        const topUpdates = {};
        const metaUpdates = {};
        Object.entries(updates).forEach(([key, val]) => {
          if (sessionKeys.includes(key)) topUpdates[key] = val;
          else metaUpdates[key] = val;
        });
        const newMetadata = { ...session.metadata, ...metaUpdates, lastModified: Date.now() };
        await database.sessions.update(id, { ...topUpdates, metadata: newMetadata });
        return { ...session, ...topUpdates, metadata: newMetadata };
      },
      () => memoryStore.updateSession(sessionId, updates)
    ),

  updatePaperAppraisal: (sessionId, paperId, appraisalUpdates) =>
    withDbFallback(
      async (database) => {
        const sId = parseInt(sessionId, 10);
        const paper = await database.papers.get([paperId, sId]);
        if (!paper) return FALLBACK;
        const newAppraisal = { ...paper.appraisal, ...appraisalUpdates };
        await database.papers.update([paperId, sId], { appraisal: newAppraisal });
        await database.sessions.update(sId, { 'metadata.lastModified': Date.now() });
        return newAppraisal;
      },
      () => memoryStore.updatePaperAppraisal(sessionId, paperId, appraisalUpdates)
    ),

  deleteSession: (sessionId) =>
    withDbFallback(
      async (database) => {
        const id = parseInt(sessionId, 10);
        await database.transaction('rw', [database.sessions, database.papers, database.pdfBlobs], async () => {
          await database.sessions.delete(id);
          await database.papers.where({ sessionId: id }).delete();
          await database.pdfBlobs.where({ sessionId: id }).delete();
        });
      },
      () => memoryStore.deleteSession(sessionId)
    ),

  saveSessionPdfBlobs: (sessionId, pdfsMap) =>
    withDbFallback(
      async (database) => {
        const sId = parseInt(sessionId, 10);
        if (!pdfsMap || pdfsMap.size === 0) return;
        const rows = Array.from(pdfsMap.entries()).map(([paperId, entry]) => ({
          paperId,
          sessionId: sId,
          fileName: entry.fileName,
          sha256: entry.sha256,
          bytes: entry.bytes,
        }));
        await database.pdfBlobs.bulkPut(rows);
      },
      () => memoryStore.saveSessionPdfBlobs(sessionId, pdfsMap)
    ),

  getPaperPdfBlob: (sessionId, paperId) =>
    withDbFallback(
      async (database) => {
        const sId = parseInt(sessionId, 10);
        return (await database.pdfBlobs.get([paperId, sId])) || null;
      },
      () => memoryStore.getPaperPdfBlob(sessionId, paperId)
    ),

  getSessionPdfBlobs: (sessionId) =>
    withDbFallback(
      async (database) => {
        const sId = parseInt(sessionId, 10);
        const rows = await database.pdfBlobs.where({ sessionId: sId }).toArray();
        const map = new Map();
        for (const r of rows) map.set(r.paperId, r);
        return map;
      },
      () => memoryStore.getSessionPdfBlobs(sessionId)
    ),

  updateSessionData: (sessionId, newMetadata, newPapersArray) =>
    withDbFallback(
      async (database) => {
        const sId = parseInt(sessionId, 10);
        const session = await database.sessions.get(sId);
        if (!session) throw new Error('Session not found');
        const isV2 = newMetadata.format === 'slr-review' || session.metadata?.format === 'slr-review';
        const poolType = newMetadata.pool_type || newMetadata.poolType || newMetadata.phase || session.poolType;
        const projectName = resolveProjectName(newMetadata, session.metadata?.filename, session.projectName);
        const existingPapers = await database.papers.where({ sessionId: sId }).toArray();
        const existingMap = new Map(existingPapers.map((p) => [p.Paper_ID, p]));
        const newPids = new Set(newPapersArray.map((p) => p.Paper_ID));
        const pidsToDelete = existingPapers.filter((p) => !newPids.has(p.Paper_ID)).map((p) => p.Paper_ID);
        const papersToAdd = [];
        const papersToUpdate = [];
        newPapersArray.forEach((paper) => {
          const normalized = normalizePaperRecord(paper, poolType, sId, isV2);
          const existing = existingMap.get(normalized.Paper_ID);
          if (existing) {
            papersToUpdate.push({
              key: [normalized.Paper_ID, sId],
              changes: {
                standard_metadata: normalized.standard_metadata,
                appraisal: { ...normalized.appraisal, ...existing.appraisal },
                rawPaper: normalized.rawPaper,
              },
            });
          } else {
            papersToAdd.push(normalized);
          }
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
        await database.transaction('rw', [database.sessions, database.papers, database.pdfBlobs], async () => {
          for (const pid of pidsToDelete) {
            await database.papers.delete([pid, sId]);
            await database.pdfBlobs.delete([pid, sId]);
          }
          if (papersToAdd.length > 0) await database.papers.bulkAdd(papersToAdd);
          for (const item of papersToUpdate) await database.papers.update(item.key, item.changes);
          await database.sessions.update(sId, {
            projectName,
            poolType,
            exportDate: newMetadata.export_date || newMetadata.exportDate || session.exportDate,
            metadata: updatedMetadata,
          });
        });
      },
      () => memoryStore.updateSessionData(sessionId, newMetadata, newPapersArray)
    ),

  exportSession: (sessionId, reviewerName) =>
    withDbFallback(
      async (database) => {
        const id = parseInt(sessionId, 10);
        const session = await database.sessions.get(id);
        if (!session) return FALLBACK;
        const papers = await database.papers.where({ sessionId: id }).toArray();
        const tempStore = new InMemorySessionStore();
        tempStore.sessions.set(id, { ...session });
        papers.forEach((p) => tempStore.papers.set(`${p.Paper_ID}___${id}`, p));
        return tempStore.exportSession(id, reviewerName);
      },
      () => memoryStore.exportSession(sessionId, reviewerName)
    ),
};

export default StorageService;
