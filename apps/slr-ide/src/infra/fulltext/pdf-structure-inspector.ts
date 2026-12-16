import crypto from 'node:crypto';
import zlib from 'node:zlib';
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFRef,
} from 'pdf-lib';

export interface PdfFontSignature {
  readonly name: string;
  readonly subtype: string | null;
  readonly baseFont: string | null;
  readonly encoding: string | null;
  readonly embeddedStreamSha256s: readonly string[];
}

export interface PdfStructureSnapshot {
  readonly pageCount: number;
  readonly fonts: readonly PdfFontSignature[];
  readonly contentSha256: string;
}

function sha256Bytes(bytes: Uint8Array): string {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function decodePdfStreamBytes(doc: PDFDocument, stream: PDFRawStream): Uint8Array {
  const filter = doc.context.lookup(stream.dict.get(PDFName.of('Filter')));
  const filterNames: string[] = [];
  if (filter instanceof PDFName) {
    filterNames.push(filter.asString());
  } else if (filter instanceof PDFArray) {
    for (let i = 0; i < filter.size(); i += 1) {
      const item = doc.context.lookup(filter.get(i));
      if (item instanceof PDFName) filterNames.push(item.asString());
    }
  }
  let bytes: Uint8Array = stream.contents;
  if (filterNames.length === 1 && filterNames[0] === '/FlateDecode') {
    try {
      bytes = zlib.inflateSync(bytes);
    } catch {
      return stream.contents;
    }
  }
  return bytes;
}

function collectFontEmbeddedStreams(
  doc: PDFDocument,
  fontDict: PDFDict
): string[] {
  const hashes: string[] = [];
  const desc = doc.context.lookup(fontDict.get(PDFName.of('FontDescriptor')));
  if (desc instanceof PDFDict) {
    for (const key of ['FontFile', 'FontFile2', 'FontFile3'] as const) {
      const refOrStream = doc.context.lookup(desc.get(PDFName.of(key)));
      if (refOrStream instanceof PDFRawStream) {
        hashes.push(sha256Bytes(decodePdfStreamBytes(doc, refOrStream)));
      }
    }
  }
  const descendants = doc.context.lookup(fontDict.get(PDFName.of('DescendantFonts')));
  if (descendants instanceof PDFArray) {
    for (let i = 0; i < descendants.size(); i += 1) {
      const child = doc.context.lookup(descendants.get(i));
      if (child instanceof PDFDict) {
        hashes.push(...collectFontEmbeddedStreams(doc, child));
      }
    }
  }
  return hashes.sort();
}

function inspectResources(
  doc: PDFDocument,
  resources: PDFDict | undefined,
  visitedXObjects: Set<string>,
  fonts: PdfFontSignature[],
  contentHasher: crypto.Hash
): void {
  if (!resources) return;
  const fontRes = doc.context.lookup(resources.get(PDFName.of('Font')));
  if (fontRes instanceof PDFDict) {
    for (const [k, v] of fontRes.entries()) {
      const fDict = doc.context.lookup(v);
      if (fDict instanceof PDFDict) {
        const sub = doc.context.lookup(fDict.get(PDFName.of('Subtype')));
        const base = doc.context.lookup(fDict.get(PDFName.of('BaseFont')));
        const enc = doc.context.lookup(fDict.get(PDFName.of('Encoding')));
        fonts.push({
          name: k.asString(),
          subtype: sub instanceof PDFName ? sub.asString() : null,
          baseFont: base instanceof PDFName ? base.asString() : null,
          encoding: enc instanceof PDFName ? enc.asString() : null,
          embeddedStreamSha256s: collectFontEmbeddedStreams(doc, fDict),
        });
      }
    }
  }

  const xObjRes = doc.context.lookup(resources.get(PDFName.of('XObject')));
  if (xObjRes instanceof PDFDict) {
    for (const [, ref] of xObjRes.entries()) {
      const refKey = ref instanceof PDFRef ? ref.toString() : '';
      if (refKey && visitedXObjects.has(refKey)) continue;
      if (refKey) visitedXObjects.add(refKey);
      const xObj = doc.context.lookup(ref);
      if (xObj instanceof PDFRawStream) {
        const subtype = doc.context.lookup(xObj.dict.get(PDFName.of('Subtype')));
        if (subtype instanceof PDFName && subtype.asString() === '/Form') {
          contentHasher.update(decodePdfStreamBytes(doc, xObj));
          const subRes = doc.context.lookup(xObj.dict.get(PDFName.of('Resources')));
          if (subRes instanceof PDFDict) {
            inspectResources(doc, subRes, visitedXObjects, fonts, contentHasher);
          }
        }
      }
    }
  }
}

export async function inspectPdfStructure(pdfBytes: Uint8Array): Promise<PdfStructureSnapshot> {
  const doc = await PDFDocument.load(pdfBytes, { updateMetadata: false });
  const pages = doc.getPages();
  const fonts: PdfFontSignature[] = [];
  const contentHasher = crypto.createHash('sha256');
  const visitedXObjects = new Set<string>();

  for (const page of pages) {
    const contents = doc.context.lookup(page.node.get(PDFName.of('Contents')));
    if (contents instanceof PDFRawStream) {
      contentHasher.update(decodePdfStreamBytes(doc, contents));
    } else if (contents instanceof PDFArray) {
      for (let i = 0; i < contents.size(); i += 1) {
        const s = doc.context.lookup(contents.get(i));
        if (s instanceof PDFRawStream) {
          contentHasher.update(decodePdfStreamBytes(doc, s));
        }
      }
    }
    const resources = doc.context.lookup(page.node.get(PDFName.of('Resources')));
    if (resources instanceof PDFDict) {
      inspectResources(doc, resources, visitedXObjects, fonts, contentHasher);
    }
  }

  return {
    pageCount: pages.length,
    fonts,
    contentSha256: contentHasher.digest('hex'),
  };
}
