import fs from 'node:fs';
import path from 'node:path';
import { expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { TWENTY_PAGE_PDF_DATA, type DemoPdfPageData } from '../../test-support/demo/dev-demo-pdf-data';
import { generate520RecordsCsv } from '../../test-support/demo/dev-demo-generator';
import { captureScreenshot } from './screenshot-helper';

export function getM4Scopus520Csv(): string {
  return generate520RecordsCsv();
}

export async function prepare20PagePdfLibrary(tmpFolder: string): Promise<string> {
  fs.mkdirSync(tmpFolder, { recursive: true });
  const pageBlocks = TWENTY_PAGE_PDF_DATA.map(
    (p: DemoPdfPageData) => `[Page ${p.pageNum}]\n${p.section}\n\n${p.paragraphs.join('\n\n')}`
  ).join('\n\n');
  fs.writeFileSync(path.join(tmpFolder, '10.1016_j.compag.2025.401.txt'), pageBlocks, 'utf8');

  const samplePdfPath = path.join(tmpFolder, 'robotic-drip-twin-2025.pdf');
  const sampleDoc = await PDFDocument.create();
  const sampleFont = await sampleDoc.embedFont(StandardFonts.Helvetica);
  for (const p of TWENTY_PAGE_PDF_DATA) {
    const page = sampleDoc.addPage([600, 800]);
    const header =
      p.pageNum === 1
        ? 'Bidirectional Digital Twin for Robotic Drip Irrigation Scheduling\n\n' + p.section
        : p.section;
    page.drawText(header, { font: sampleFont, size: 10, x: 50, y: 750 });
    let y = 700;
    for (const para of p.paragraphs) {
      page.drawText(para.replace(/[^\x20-\x7E]/g, ' ').slice(0, 75), { font: sampleFont, size: 9, x: 50, y });
      y -= 25;
    }
    if (p.quote) {
      page.drawText(p.quote.text.replace(/[^\x20-\x7E]/g, ' ').slice(0, 75), { font: sampleFont, size: 9, x: 50, y });
    }
  }
  const samplePdfRaw = await sampleDoc.save();
  const samplePdfBytes = Buffer.concat([Buffer.from(samplePdfRaw), Buffer.from('\n% PAD ' + 'X'.repeat(60000))]);
  fs.writeFileSync(samplePdfPath, samplePdfBytes);
  return samplePdfPath;
}

export async function captureAndVerifyScreen(page: Page, prefix: string): Promise<void> {
  await page.evaluate(() => {
    document.querySelectorAll<HTMLElement>('[data-sonner-toast]').forEach((t) => {
      t.style.display = 'none';
      t.style.pointerEvents = 'none';
    });
  });
  await page.waitForTimeout(300);

  if (prefix.startsWith('review')) {
    await expect(page.getByText(/Record \d+ of/i)).toBeVisible();
    const expandBtn = page.getByRole('button', { name: 'Expand review queue' });
    if (await expandBtn.isVisible()) {
      await expandBtn.click();
      await expect(page.getByRole('button', { name: 'Collapse review queue' })).toBeVisible();
    }
  }

  await page.setViewportSize({ width: 1440, height: 900 });
  if ((await page.locator('html').getAttribute('data-theme')) === 'dark') {
    await page.getByRole('button', { name: /Theme:/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
  expect(await page.evaluate(() => (document.scrollingElement ? document.scrollingElement.scrollHeight <= window.innerHeight : true))).toBe(true);
  const checkAxe = async () => {
    const res = await new AxeBuilder({ page }).analyze();
    expect(res.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
  };

  await captureScreenshot(page, `${prefix}-1440x900-light.png`, 'm4.spec.ts');
  await checkAxe();
  await page.getByRole('button', { name: /Theme:/ }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await captureScreenshot(page, `${prefix}-1440x900-dark.png`, 'm4.spec.ts');
  await checkAxe();
  await page.setViewportSize({ width: 1920, height: 1080 });
  await captureScreenshot(page, `${prefix}-1920x1080-dark.png`, 'm4.spec.ts');
  await page.getByRole('button', { name: /Theme:/ }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await captureScreenshot(page, `${prefix}-1920x1080-light.png`, 'm4.spec.ts');
  await page.setViewportSize({ width: 1440, height: 900 });
}
