import { PDFDocument, StandardFonts } from 'pdf-lib';

export async function createSimpleTestPdf(title: string, text: string, doi?: string): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const p1 = doc.addPage([600, 800]);
  p1.drawText(`Title: ${title}\nAbstract:\n`, { font, size: 10, x: 50, y: 750 });
  
  const words = text.split(' ');
  const chunks: string[] = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).length > 65) {
      chunks.push(cur.trim());
      cur = w;
    } else {
      cur += ' ' + w;
    }
  }
  if (cur.trim()) chunks.push(cur.trim());

  let y = 710;
  for (const chunk of chunks) {
    p1.drawText(chunk, { font, size: 9, x: 50, y });
    y -= 15;
  }

  const p2 = doc.addPage([600, 800]);
  p2.drawText(`References and experimental results.\nDOI: ${doi || '10.1109/JPROC.2026.001'}`, {
    font,
    size: 10,
    x: 50,
    y: 750,
  });
  let y2 = 700;
  for (const chunk of chunks) {
    p2.drawText(chunk, { font, size: 9, x: 50, y: y2 });
    y2 -= 15;
  }

  const bytes = await doc.save();
  return Buffer.concat([Buffer.from(bytes), Buffer.from('\n% PAD ' + 'X'.repeat(60000))]);
}
