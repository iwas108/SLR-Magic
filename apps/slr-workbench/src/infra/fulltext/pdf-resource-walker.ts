import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
} from 'pdf-lib';

export interface DiscoveredPdfImage {
  readonly refKey: string;
  readonly name: string;
  readonly stream: PDFRawStream;
}

export function resolveIccBasedChannels(
  doc: PDFDocument,
  csObj: unknown
): 1 | 3 | null {
  const cs = doc.context.lookup(csObj as never);
  if (!(cs instanceof PDFArray) || cs.size() < 2) return null;
  const first = doc.context.lookup(cs.get(0));
  if (!(first instanceof PDFName) || first.asString() !== '/ICCBased') return null;
  const profile = doc.context.lookup(cs.get(1));
  if (!(profile instanceof PDFRawStream)) return null;
  const nObj = doc.context.lookup(profile.dict.get(PDFName.of('N')));
  if (!(nObj instanceof PDFNumber)) return null;
  const n = nObj.asNumber();
  if (n === 1 || n === 3) return n;
  return null;
}

export function collectImageEntriesFromResources(params: {
  readonly doc: PDFDocument;
  readonly resourcesObj: unknown;
  readonly pageIdx: number;
  readonly seenImageRefs: Set<string>;
  readonly seenFormRefs: Set<string>;
  readonly depth?: number;
  readonly out?: DiscoveredPdfImage[];
}): DiscoveredPdfImage[] {
  const depth = params.depth ?? 0;
  const out = params.out ?? [];
  if (depth > 4) return out;

  const res = params.doc.context.lookup(params.resourcesObj as never);
  if (!(res instanceof PDFDict)) return out;
  const xObjects = params.doc.context.lookup(res.get(PDFName.of('XObject')));
  if (!(xObjects instanceof PDFDict)) return out;

  for (const [name, refObj] of xObjects.entries()) {
    const refKey = refObj instanceof PDFRef ? refObj.toString() : `${params.pageIdx}:${depth}:${name.asString()}`;
    const stream = params.doc.context.lookup(refObj);
    if (!(stream instanceof PDFRawStream)) continue;
    const subtype = params.doc.context.lookup(stream.dict.get(PDFName.of('Subtype')));
    if (!(subtype instanceof PDFName)) continue;

    if (subtype.asString() === '/Image') {
      if (params.seenImageRefs.has(refKey)) continue;
      params.seenImageRefs.add(refKey);
      out.push({ refKey, name: name.asString(), stream });
    } else if (subtype.asString() === '/Form') {
      if (params.seenFormRefs.has(refKey)) continue;
      params.seenFormRefs.add(refKey);
      const formRes = stream.dict.get(PDFName.of('Resources'));
      if (formRes) {
        collectImageEntriesFromResources({
          doc: params.doc,
          resourcesObj: formRes,
          pageIdx: params.pageIdx,
          seenImageRefs: params.seenImageRefs,
          seenFormRefs: params.seenFormRefs,
          depth: depth + 1,
          out,
        });
      }
    }
  }
  return out;
}

export function collectProtectedStreamRefs(doc: PDFDocument): Set<string> {
  const protectedRefs = new Set<string>();
  const addFontRefs = (resObj: unknown, seenRes: Set<unknown>, depth: number) => {
    if (depth > 4 || !resObj || seenRes.has(resObj)) return;
    seenRes.add(resObj);
    const res = doc.context.lookup(resObj as never);
    if (!(res instanceof PDFDict)) return;

    const fonts = doc.context.lookup(res.get(PDFName.of('Font')));
    if (fonts instanceof PDFDict) {
      for (const [, fRef] of fonts.entries()) {
        const fDict = doc.context.lookup(fRef);
        if (!(fDict instanceof PDFDict)) continue;
        const addDesc = (dObj: unknown) => {
          const desc = doc.context.lookup(dObj as never);
          if (!(desc instanceof PDFDict)) return;
          for (const key of ['FontFile', 'FontFile2', 'FontFile3']) {
            const ff = desc.get(PDFName.of(key));
            if (ff instanceof PDFRef) protectedRefs.add(ff.toString());
          }
        };
        addDesc(fDict.get(PDFName.of('FontDescriptor')));
        const descFonts = doc.context.lookup(fDict.get(PDFName.of('DescendantFonts')));
        if (descFonts instanceof PDFArray) {
          for (let i = 0; i < descFonts.size(); i += 1) {
            const df = doc.context.lookup(descFonts.get(i));
            if (df instanceof PDFDict) addDesc(df.get(PDFName.of('FontDescriptor')));
          }
        }
      }
    }

    const xObjects = doc.context.lookup(res.get(PDFName.of('XObject')));
    if (xObjects instanceof PDFDict) {
      for (const [, xRef] of xObjects.entries()) {
        const st = doc.context.lookup(xRef);
        if (st instanceof PDFRawStream) {
          const formRes = st.dict.get(PDFName.of('Resources'));
          if (formRes) addFontRefs(formRes, seenRes, depth + 1);
        }
      }
    }
  };

  const seenRes = new Set<unknown>();
  for (const page of doc.getPages()) {
    const cObj = page.node.get(PDFName.of('Contents'));
    if (cObj instanceof PDFRef) protectedRefs.add(cObj.toString());
    else if (cObj instanceof PDFArray) {
      for (let i = 0; i < cObj.size(); i += 1) {
        const item = cObj.get(i);
        if (item instanceof PDFRef) protectedRefs.add(item.toString());
      }
    }
    addFontRefs(page.node.get(PDFName.of('Resources')), seenRes, 0);
  }
  return protectedRefs;
}
