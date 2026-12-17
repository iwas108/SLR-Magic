import child_process from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { checkNodeRuntimeVersion } from '@/application/use-cases/pdf-storage-config';
import { joinPdfTextItems } from '@/domain/fulltext/pdf-geometry-join';
import { extractPdfWithWorker, getWorkerScriptPath } from '@/infra/fulltext/pdf-text-extractor';

describe('Item 13: Extract worker .mjs parity, Node version check, and child process execution', () => {
  it('keeps pdf-geometry-join.mjs identical to transpiled pdf-geometry-join.ts and free of .ts runtime imports', async () => {
    const tsPath = path.resolve(process.cwd(), 'src/domain/fulltext/pdf-geometry-join.ts');
    const mjsPath = path.resolve(process.cwd(), 'src/infra/fulltext/pdf-geometry-join.mjs');
    const workerPath = getWorkerScriptPath();

    const tsSource = fs.readFileSync(tsPath, 'utf8').replace(/\r\n/g, '\n');
    const transpiled = ts.transpileModule(tsSource, {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ESNext,
        removeComments: false,
      },
    });
    const expectedMjs =
      '// AUTO-GENERATED from src/domain/fulltext/pdf-geometry-join.ts — do not edit directly.\n' +
      transpiled.outputText.replace(/\r\n/g, '\n');
    const actualMjs = fs.readFileSync(mjsPath, 'utf8').replace(/\r\n/g, '\n');

    expect(actualMjs).toBe(expectedMjs);

    const workerSource = fs.readFileSync(workerPath, 'utf8');
    expect(workerSource).not.toContain('.ts');
    expect(workerSource).toContain('./pdf-geometry-join.mjs');

    // Verify functional parity on sample items
    const sampleItems = [
      { str: 'Real-', width: 25, height: 10, transform: [10, 0, 0, 10, 50, 700] },
      { str: 'time', width: 20, height: 10, transform: [10, 0, 0, 10, 50, 685] },
    ];
    const tsResult = joinPdfTextItems(sampleItems);
    expect(tsResult.text).toBe('Real-\ntime');
  });

  it('checks Node runtime version accurately', () => {
    const current = checkNodeRuntimeVersion();
    expect(current.isSupported).toBe(true);
    expect(current.major).toBeGreaterThanOrEqual(20);

    const legacy = checkNodeRuntimeVersion('18.19.0');
    expect(legacy.major).toBe(18);
    expect(legacy.minor).toBe(19);
    expect(legacy.isSupported).toBe(false);

    const malformed = checkNodeRuntimeVersion('invalid');
    expect(malformed.major).toBe(0);
    expect(malformed.minor).toBe(0);
    expect(malformed.isSupported).toBe(false);
  });

  it('runs extract-worker.mjs as a child process on a generated PDF and returns v2 extracted text', { timeout: 30000 }, async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-worker-test-'));
    try {
      const pdfDoc = await PDFDocument.create();
      const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
      const page = pdfDoc.addPage([600, 400]);
      page.drawText('Geometry-aware worker extraction test on generated PDF.', {
        font,
        size: 12,
        x: 50,
        y: 350,
      });
      const pdfBytes = await pdfDoc.save();
      const pdfPath = path.join(tmpDir, 'generated.pdf');
      fs.writeFileSync(pdfPath, pdfBytes);

      // 1. Direct child_process execution of extract-worker.mjs under plain node
      const workerPath = getWorkerScriptPath();
      const proc = child_process.spawnSync(process.execPath, [workerPath, pdfPath], {
        encoding: 'utf8',
      });
      expect(proc.status).toBe(0);
      const parsed = JSON.parse(proc.stdout) as {
        extractorVersion: number;
        pageCount: number;
        pages: Array<{ pageNumber: number; textRaw: string }>;
      };
      expect(parsed.extractorVersion).toBe(2);
      expect(parsed.pageCount).toBe(1);
      expect(parsed.pages[0]?.textRaw).toContain('Geometry-aware worker extraction test on generated PDF.');

      // 2. Through extractPdfWithWorker helper
      const res = await extractPdfWithWorker(pdfPath);
      expect(res.extractionFailed).toBe(false);
      expect(res.pageCount).toBe(1);
      expect(res.pages[0]?.textRaw).toContain('Geometry-aware worker extraction test on generated PDF.');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
