'use client';

export async function exportImageToPdf(options: {
  readonly filename: string;
  readonly dataUrl: string;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly targetWidthMm?: number;
  readonly marginMm?: number;
}): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const targetWidthMm = options.targetWidthMm ?? 190;
  const targetHeightMm = Math.max(40, Math.round((options.heightPx / options.widthPx) * targetWidthMm));
  const marginMm = options.marginMm ?? 0;
  const pageWidthMm = targetWidthMm + marginMm * 2;
  const pageHeightMm = targetHeightMm + marginMm * 2;

  const pdf = new jsPDF({
    orientation: pageWidthMm >= pageHeightMm ? 'landscape' : 'portrait',
    unit: 'mm',
    format: [pageWidthMm, pageHeightMm],
    compress: true,
  });
  pdf.addImage(options.dataUrl, 'PNG', marginMm, marginMm, targetWidthMm, targetHeightMm, undefined, 'FAST');
  pdf.save(options.filename.endsWith('.pdf') ? options.filename : `${options.filename}.pdf`);
}

export async function exportSvgToPdf(
  svgString: string,
  options: { readonly filename: string; readonly marginMm?: number },
): Promise<void> {
  const [{ jsPDF }, { svg2pdf }] = await Promise.all([import('jspdf'), import('svg2pdf.js')]);
  const doc = new DOMParser().parseFromString(svgString, 'image/svg+xml');
  const svgEl = doc.documentElement as unknown as SVGElement;
  if (!svgEl || svgEl.nodeName === 'parsererror') {
    throw new Error('Failed to parse SVG for PDF export.');
  }

  let widthPx = 980;
  let heightPx = 760;
  const viewBox = svgEl.getAttribute('viewBox');
  if (viewBox) {
    const parts = viewBox.split(/\s+/).map(Number);
    if (parts.length === 4 && parts[2]! > 0 && parts[3]! > 0) {
      widthPx = parts[2]!;
      heightPx = parts[3]!;
    }
  }
  const marginMm = options.marginMm ?? 4;
  const targetWidthMm = 190;
  const targetHeightMm = (heightPx / widthPx) * targetWidthMm;
  const pageWidthMm = targetWidthMm + marginMm * 2;
  const pageHeightMm = targetHeightMm + marginMm * 2;

  const pdf = new jsPDF({
    orientation: pageWidthMm >= pageHeightMm ? 'landscape' : 'portrait',
    unit: 'mm',
    format: [pageWidthMm, pageHeightMm],
    compress: true,
  });
  await svg2pdf(svgEl, pdf, { x: marginMm, y: marginMm, width: targetWidthMm, height: targetHeightMm });
  pdf.save(options.filename.endsWith('.pdf') ? options.filename : `${options.filename}.pdf`);
}
