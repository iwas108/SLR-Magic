import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let tempPdfRoot: string | null = null;

export async function setup(): Promise<() => Promise<void>> {
  tempPdfRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'slr-test-pdfs-'));
  process.env.SLR_PDF_ROOT = tempPdfRoot;

  return async () => {
    if (tempPdfRoot && fs.existsSync(tempPdfRoot)) {
      try {
        fs.rmSync(tempPdfRoot, { recursive: true, force: true });
      } catch {
        // Ignore cleanup failure on exit
      }
    }
    delete process.env.SLR_PDF_ROOT;
  };
}
