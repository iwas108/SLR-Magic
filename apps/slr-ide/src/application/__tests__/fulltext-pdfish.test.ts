import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '@/infra/container';
import { createProject } from '../use-cases/project-use-cases';
import { freezeProtocol, seedProtocolFromDocs } from '../use-cases/protocol-use-cases';
import { createManualRecord } from '../use-cases/manual-and-v1-import-use-cases';
import {
  getPdfishConfig,
  updatePdfishConfig,
  testPdfishConnection,
  previewPdfishImport,
  importPdfishRecords,
  lookupPdfishForRecord,
} from '../use-cases/fulltext-pdfish';
import { SimulatedPdfishClient } from '@/test-support/retrieval/simulated-pdfish-client';

const SAMPLE_VALID_PDF = Buffer.from(
  `%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n3 0 obj\n<< /Type /Page /Parent 2 0 R /Contents 4 0 R >>\nendobj\n4 0 obj\n<< /Length 120 >>\nstream\nBT /F1 12 Tf 100 700 Td (Autonomous Maintenance Robots in Industrial Computing) Tj ET\nendstream\nendobj\nxref\n0 5\n0000000000 65535 f\n0000000009 00000 n\n0000000058 00000 n\n0000000115 00000 n\n0000000189 00000 n\ntrailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n360\n%%EOF`
);

describe('PDFish External PDF Service Integration', () => {
  let tempDir: string;
  let container: AppContainer;
  let projectId: string;
  let rec1Id: string;
  let rec2Id: string;
  let rec3Id: string;
  let simulatedClient: SimulatedPdfishClient;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-pdfish-test-'));
    simulatedClient = new SimulatedPdfishClient();

    container = await createContainer({
      dbPath: path.join(tempDir, 'test.db'),
      backupDir: path.join(tempDir, 'backups'),
      pdfishClient: simulatedClient,
    });

    const projRes = createProject(container, { name: 'PDFish Review Project', description: 'Testing PDFish' });
    if (!projRes.ok) throw new Error('Failed to create project');
    projectId = projRes.value.id;

    const seedRes = seedProtocolFromDocs(container, projectId);
    if (!seedRes.ok) throw new Error('Failed to seed protocol');
    const frzRes = freezeProtocol(container, projectId, seedRes.value.id);
    if (!frzRes.ok) throw new Error('Failed to freeze protocol');

    const r1 = createManualRecord(container, projectId, {
      title: 'Autonomous Maintenance Robots in Industrial Computing',
      authors: 'Jia, Q.',
      year: '2026',
      doi: '10.1145/3829918.3829998',
      abstract: 'Abstract for maintenance robots research.',
    });
    const r2 = createManualRecord(container, projectId, {
      title: 'Digital Twins for Marine Engine-Room Systems',
      authors: 'Smith, J.',
      year: '2025',
      doi: '10.1109/TII.2025.101',
      abstract: 'Abstract for marine engines digital twin.',
    });
    const r3 = createManualRecord(container, projectId, {
      title: 'Underwater Acoustic Communication for Sensor Networks',
      authors: 'Doe, A.',
      year: '2024',
      doi: '10.1109/OCEANS.2024.102',
      abstract: 'Abstract for underwater sensors.',
    });

    rec1Id = (r1 as { value: { recordId: string } }).value.recordId;
    rec2Id = (r2 as { value: { recordId: string } }).value.recordId;
    rec3Id = (r3 as { value: { recordId: string } }).value.recordId;
  });

  afterEach(() => {
    try {
      container.close();
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors
    }
  });

  describe('Configuration & Connection Testing', () => {
    it('returns default settings when not configured', () => {
      const cfg = getPdfishConfig(container);
      expect(cfg.enabled).toBe(false);
      expect(cfg.baseUrl).toBe('http://localhost:5000');
    });

    it('blocks preview, import, and lookup when PDFish is disabled by default', async () => {
      const pRes = await previewPdfishImport(container, projectId);
      expect(pRes.ok).toBe(false);
      if (!pRes.ok) expect(pRes.error).toMatch(/disabled by default/i);

      const iRes = await importPdfishRecords(container, projectId, { recordIds: [rec1Id] });
      expect(iRes.ok).toBe(false);
      if (!iRes.ok) expect(iRes.error).toMatch(/disabled by default/i);

      const lRes = await lookupPdfishForRecord(container, projectId, { recordId: rec1Id });
      expect(lRes.ok).toBe(false);
      if (!lRes.ok) expect(lRes.error).toMatch(/disabled by default/i);
    });

    it('updates and persists configuration in appSettings', () => {
      const updateRes = updatePdfishConfig(container, {
        enabled: true,
        baseUrl: 'http://192.168.1.150:5000/',
        batchId: 'batch_2026_01',
      });
      expect(updateRes.ok).toBe(true);
      if (updateRes.ok) {
        expect(updateRes.value.baseUrl).toBe('http://192.168.1.150:5000');
        expect(updateRes.value.batchId).toBe('batch_2026_01');
      }

      const fresh = getPdfishConfig(container);
      expect(fresh.baseUrl).toBe('http://192.168.1.150:5000');
      expect(fresh.batchId).toBe('batch_2026_01');
    });

    it('rejects invalid URL format in configuration', () => {
      const invalid = updatePdfishConfig(container, {
        baseUrl: 'invalid-url',
      });
      expect(invalid.ok).toBe(false);
      if (!invalid.ok) {
        expect(invalid.error).toContain("must begin with 'http://' or 'https://'");
      }
    });

    it('tests connection with simulated client', async () => {
      const okRes = await testPdfishConnection(container, 'http://192.168.1.100:5000');
      expect(okRes.ok).toBe(true);
      if (okRes.ok) {
        expect(okRes.value.ok).toBe(true);
        expect(okRes.value.message).toContain('Connected to PDFish');
      }

      simulatedClient.setConnectionStatus(false);
      const failRes = await testPdfishConnection(container, 'http://192.168.1.100:5000');
      expect(failRes.ok).toBe(true);
      if (failRes.ok) {
        expect(failRes.value.ok).toBe(false);
        expect(failRes.value.message).toContain('Failed to connect');
      }
    });
  });

  describe('Bulk Preview & Import with Double-Check', () => {
    beforeEach(() => {
      updatePdfishConfig(container, { enabled: true });
    });

    it('previews candidates and separates ready from unavailable', async () => {
      simulatedClient.setCustomRecord(rec1Id, {
        recordId: rec1Id,
        isValid: true,
        retrievalStatus: 'VERIFIED',
        title: 'Autonomous Maintenance Robots in Industrial Computing',
        doi: '10.1145/3829918.3829998',
        fileSizeBytes: SAMPLE_VALID_PDF.length,
        pageCount: 1,
        titleMatchScore: 97.0,
        sha256: crypto.createHash('sha256').update(SAMPLE_VALID_PDF).digest('hex'),
        validityReason: 'Valid PDF verified on disk',
      });

      simulatedClient.setCustomRecord(rec2Id, {
        recordId: rec2Id,
        isValid: true,
        retrievalStatus: 'DOWNLOADED',
        title: 'Digital Twins for Marine Engine-Room Systems',
        doi: '10.1109/TII.2025.101',
        fileSizeBytes: SAMPLE_VALID_PDF.length,
        pageCount: 1,
        titleMatchScore: 88.0,
        sha256: crypto.createHash('sha256').update(SAMPLE_VALID_PDF).digest('hex'),
        validityReason: 'Downloaded from host',
      });

      simulatedClient.setCustomRecord(rec3Id, {
        recordId: rec3Id,
        isValid: false,
        retrievalStatus: 'FAILED',
        validityReason: "Status 'FAILED' not eligible",
      });

      const previewRes = await previewPdfishImport(container, projectId);
      expect(previewRes.ok).toBe(true);
      if (previewRes.ok) {
        const { summary } = previewRes.value;
        expect(summary.readyToAttach.map((r) => r.recordId)).toEqual([rec1Id, rec2Id]);
        expect(summary.unavailableInPdfish.map((r) => r.recordId)).toEqual([rec3Id]);
      }
    });

    it('imports records, attaches them, and runs evaluatePdfChecks double-check', async () => {
      simulatedClient.setCustomDownload(rec1Id, SAMPLE_VALID_PDF);

      const importRes = await importPdfishRecords(container, projectId, {
        recordIds: [rec1Id],
      });

      expect(importRes.ok).toBe(true);
      if (importRes.ok) {
        expect(importRes.value.attachedCount).toBe(1);
        expect(importRes.value.errors).toEqual([]);
      }

      // Verify file exists on disk and database
      const files = container.fulltexts.listFiles(projectId);
      expect(files.length).toBe(1);
      expect(files[0]?.recordId).toBe(rec1Id);
      expect(files[0]?.matchedBy).toBe('PDFISH_RECORD_ID');

      // Verify retrieval event provenance
      const events = container.fulltexts.listRetrievalEvents(projectId);
      expect(events.length).toBe(1);
      expect(events[0]?.source).toBe('PDFISH');
      expect(events[0]?.status).toBe('RETRIEVED');

      // Verify double check was executed and recorded
      const checks = container.fulltexts.listFileChecks(projectId);
      expect(checks.length).toBe(1);
      expect(checks[0]?.status).toBe('INVALID');
      expect(checks[0]?.reasonsJson).toContain('file size < 5 KB');
    });

    it('handles download errors gracefully during chunked import', async () => {
      simulatedClient.setCustomDownload(rec2Id, new Error('Network error 500'));

      const importRes = await importPdfishRecords(container, projectId, {
        recordIds: [rec2Id],
      });

      expect(importRes.ok).toBe(true);
      if (importRes.ok) {
        expect(importRes.value.attachedCount).toBe(0);
        expect(importRes.value.errors.length).toBe(1);
        expect(importRes.value.errors[0]?.recordId).toBe(rec2Id);
        expect(importRes.value.errors[0]?.reason).toContain('Network error 500');
      }
    });

    it('looks up single record on demand for inspector', async () => {
      simulatedClient.setCustomRecord(rec1Id, {
        recordId: rec1Id,
        isValid: true,
        retrievalStatus: 'VERIFIED',
        title: 'Autonomous Maintenance Robots in Industrial Computing',
        doi: '10.1145/3829918.3829998',
        fileSizeBytes: SAMPLE_VALID_PDF.length,
        pageCount: 1,
        titleMatchScore: 97.0,
        sha256: crypto.createHash('sha256').update(SAMPLE_VALID_PDF).digest('hex'),
        validityReason: 'Valid PDF verified on disk',
      });
      simulatedClient.setCustomDownload(rec1Id, SAMPLE_VALID_PDF);

      const lookupRes = await lookupPdfishForRecord(container, projectId, {
        recordId: rec1Id,
      });

      expect(lookupRes.ok).toBe(true);
      if (lookupRes.ok) {
        expect(lookupRes.value.status).toBe('FOUND');
        expect(lookupRes.value.isValid).toBe(true);
        expect(lookupRes.value.title).toBe('Autonomous Maintenance Robots in Industrial Computing');
      }
    });
  });
});
