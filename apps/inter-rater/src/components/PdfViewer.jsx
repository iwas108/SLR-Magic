import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Upload, FileText, ExternalLink, ChevronLeft, ChevronRight, ZoomIn, ZoomOut, Search } from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;

function base64ToUint8Array(base64) {
  try {
    const bin = atob(base64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) arr[i] = bin.charCodeAt(i);
    return arr;
  } catch {
    return null;
  }
}

function computeHighlightRects(textItems, needle, viewport, scale) {
  if (!needle || needle.length < 3) return [];
  const norm = (s) => s.toLowerCase().replace(/\s+/g, ' ').trim();
  const target = norm(needle);
  let joined = '';
  const spans = [];
  for (const item of textItems) {
    const s = item.str || '';
    if (!s) continue;
    if (joined.length > 0) joined += ' ';
    const start = joined.length;
    joined += s.toLowerCase().replace(/\s+/g, ' ');
    spans.push({ item, start, end: joined.length });
  }
  const phraseIdx = joined.indexOf(target);
  const matched = [];
  if (phraseIdx >= 0) {
    const phraseEnd = phraseIdx + target.length;
    for (const sp of spans) {
      if (sp.end > phraseIdx && sp.start < phraseEnd) matched.push(sp.item);
    }
  } else {
    const tokens = target.split(/\s+/).filter((t) => t.length >= 4);
    for (const item of textItems) {
      const str = (item.str || '').toLowerCase();
      if (str && (str.includes(target) || (tokens.length > 0 && tokens.some((t) => str.includes(t))))) {
        matched.push(item);
      }
    }
  }
  return matched.map((item) => {
    const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
    const h = Math.max(10, Math.hypot(tx[2], tx[3]) || (item.height || 10) * scale);
    return { x: tx[4], y: tx[5] - h, w: Math.max(12, (item.width || 20) * scale), h };
  });
}

const PdfViewer = ({
  url,
  base64,
  bytes = null,
  embeddedName = '',
  highlightQuote = '',
  targetPage = null,
  targetNonce = 0,
  onAttachLocalPdf,
}) => {
  const [localFile, setLocalFile] = useState(null);
  const [pdfDoc, setPdfDoc] = useState(null);
  const [numPages, setNumPages] = useState(0);
  const [pageState, setPageState] = useState({ nonce: 0, page: null });
  const [scale, setScale] = useState(1.15);
  const [queryState, setQueryState] = useState({ nonce: 0, query: null });
  const [matchRects, setMatchRects] = useState([]);
  const [loadError, setLoadError] = useState(null);
  const fileInputRef = useRef(null);
  const canvasRef = useRef(null);
  const textLayerRef = useRef(null);
  const renderTaskRef = useRef(null);

  const setUserPage = (p) => setPageState({ nonce: targetNonce, page: p });
  const setUserQuery = (q) => setQueryState({ nonce: targetNonce, query: q });

  const activeBytes = useMemo(() => {
    if (localFile?.bytes) return localFile.bytes;
    if (bytes) return bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (base64) return base64ToUint8Array(base64);
    return null;
  }, [localFile, bytes, base64]);

  const activeDoc = activeBytes ? pdfDoc : null;
  const activeNumPages = activeBytes ? numPages : 0;
  const activeUserQuery = queryState.nonce === targetNonce ? queryState.query : null;
  const activeUserPage = pageState.nonce === targetNonce ? pageState.page : null;
  const searchQuery = activeUserQuery !== null ? activeUserQuery : (highlightQuote || '');
  const rawPage = activeUserPage !== null ? activeUserPage : (targetPage ? Number(targetPage) : 1);
  const pageNum = activeNumPages > 0 ? Math.min(Math.max(1, rawPage || 1), activeNumPages) : 1;

  useEffect(() => {
    let cancelled = false;
    if (!activeBytes) return undefined;
    const task = pdfjsLib.getDocument({ data: activeBytes.slice() });
    task.promise
      .then((doc) => {
        if (cancelled) return;
        setLoadError(null);
        setPdfDoc(doc);
        setNumPages(doc.numPages);
      })
      .catch((err) => {
        if (!cancelled) setLoadError(err?.message || 'Failed to parse PDF document.');
      });
    return () => {
      cancelled = true;
      task.destroy().catch(() => {});
    };
  }, [activeBytes]);

  useEffect(() => {
    let cancelled = false;
    if (!activeDoc || !canvasRef.current) return undefined;
    if (renderTaskRef.current) {
      try { renderTaskRef.current.cancel(); } catch { /* ignore */ }
      renderTaskRef.current = null;
    }

    activeDoc.getPage(pageNum).then(async (page) => {
      if (cancelled || !canvasRef.current) return;
      const viewport = page.getViewport({ scale });
      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      const task = page.render({ canvasContext: ctx, viewport });
      renderTaskRef.current = task;
      try {
        await task.promise;
      } catch (err) {
        if (err?.name === 'RenderingCancelledException') return;
        throw err;
      }
      if (cancelled) return;

      const textContent = await page.getTextContent();
      if (cancelled) return;
      if (textLayerRef.current && typeof pdfjsLib.TextLayer === 'function') {
        textLayerRef.current.innerHTML = '';
        textLayerRef.current.style.width = `${viewport.width}px`;
        textLayerRef.current.style.height = `${viewport.height}px`;
        try {
          const tl = new pdfjsLib.TextLayer({
            textContentSource: textContent,
            container: textLayerRef.current,
            viewport,
          });
          await tl.render();
        } catch {
          // ignore TextLayer fallback error in headless environments
        }
      }
      if (cancelled) return;
      setMatchRects(computeHighlightRects(textContent.items, searchQuery, viewport, scale));
    }).catch(() => {});

    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        try { renderTaskRef.current.cancel(); } catch { /* ignore */ }
      }
    };
  }, [activeDoc, pageNum, scale, searchQuery]);

  const handleAttachLocalPdf = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buf = await file.arrayBuffer();
    const u8 = new Uint8Array(buf);
    setUserPage(1);
    setLocalFile({ name: file.name, bytes: u8 });
    onAttachLocalPdf?.(file.name, u8);
    e.target.value = '';
  };

  const sourceLabel = localFile
    ? `Local PDF: ${localFile.name}`
    : bytes
      ? `Embedded PDF: ${embeddedName || 'Bundle Copy'}`
      : base64
        ? 'Embedded Bundle PDF'
        : 'No local PDF attached';

  return (
    <div className="flex flex-col h-full min-h-[500px] bg-card rounded-xl overflow-hidden border border-border relative">
      <div className="px-3 py-2 bg-muted/40 border-b border-border flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 text-xs text-muted-foreground min-w-0">
          <FileText className="w-3.5 h-3.5 text-primary shrink-0" />
          <span className="font-semibold text-foreground truncate">{sourceLabel}</span>
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          {activeDoc && (
            <>
              <div className="flex items-center gap-1 border border-border rounded-lg px-1.5 py-0.5 bg-background">
                <Search className="w-3 h-3 text-muted-foreground" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setUserQuery(e.target.value)}
                  placeholder="Highlight quote..."
                  className="w-28 text-xs bg-transparent outline-none"
                />
              </div>
              <button type="button" onClick={() => setUserPage(Math.max(1, pageNum - 1))} disabled={pageNum <= 1} className="p-1 border border-border rounded-lg disabled:opacity-40 cursor-pointer"><ChevronLeft className="w-3.5 h-3.5" /></button>
              <span className="text-xs font-mono px-1">{pageNum}/{activeNumPages}</span>
              <button type="button" onClick={() => setUserPage(Math.min(activeNumPages, pageNum + 1))} disabled={pageNum >= activeNumPages} className="p-1 border border-border rounded-lg disabled:opacity-40 cursor-pointer"><ChevronRight className="w-3.5 h-3.5" /></button>
              <button type="button" onClick={() => setScale((s) => Math.max(0.6, Number((s - 0.15).toFixed(2))))} className="p-1 border border-border rounded-lg cursor-pointer"><ZoomOut className="w-3.5 h-3.5" /></button>
              <button type="button" onClick={() => setScale((s) => Math.min(2.4, Number((s + 0.15).toFixed(2))))} className="p-1 border border-border rounded-lg cursor-pointer"><ZoomIn className="w-3.5 h-3.5" /></button>
            </>
          )}
          <input ref={fileInputRef} type="file" accept="application/pdf,.pdf" className="hidden" onChange={handleAttachLocalPdf} />
          <button type="button" onClick={() => fileInputRef.current?.click()} className="inline-flex items-center gap-1 px-2.5 py-1 bg-primary/10 hover:bg-primary/20 text-primary border border-primary/20 rounded-lg text-xs font-bold cursor-pointer">
            <Upload className="w-3 h-3" />
            {localFile || bytes ? 'Replace PDF' : 'Attach Local PDF'}
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-auto bg-muted/20 p-3 flex justify-center">
        {!activeBytes ? (
          <div className="flex flex-col items-center justify-center p-8 text-center my-auto">
            <FileText className="w-10 h-10 text-muted-foreground/40 mb-3" />
            <h4 className="text-sm font-bold text-foreground mb-1">Local Offline PDF Reader</h4>
            <p className="text-xs text-muted-foreground max-w-sm mb-4">
              Blinded .slr-review bundles keep file sizes lean. Attach your authorized local PDF copy to inspect pages and highlight verbatim [Page N] quotes locally.
            </p>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => fileInputRef.current?.click()} className="px-4 py-2 bg-primary text-primary-foreground rounded-xl text-xs font-bold hover:opacity-90 cursor-pointer inline-flex items-center gap-1.5">
                <Upload className="w-3.5 h-3.5" />
                Attach Local PDF
              </button>
              {url && (
                <a href={url} target="_blank" rel="noopener noreferrer" className="px-3 py-2 border border-border rounded-xl text-xs font-semibold inline-flex items-center gap-1.5">
                  <span>Open URL</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          </div>
        ) : loadError ? (
          <div className="text-xs text-rose-600 p-4">{loadError}</div>
        ) : (
          <div className="relative inline-block shadow-sm bg-white select-text">
            <canvas ref={canvasRef} className="block" />
            <div ref={textLayerRef} className="textLayer absolute inset-0 overflow-hidden opacity-25 select-text" />
            {matchRects.map((r, i) => (
              <div
                key={i}
                style={{ left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` }}
                className="absolute bg-yellow-300/45 border-b-2 border-amber-500 pointer-events-none"
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default PdfViewer;
