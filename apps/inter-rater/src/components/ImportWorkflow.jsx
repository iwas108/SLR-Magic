import React, { useState } from 'react';
import { StorageService } from '../StorageService';
import { decompressSlrPackage } from '../lib/slrCompression';
import { getStageMeta, isSlrReviewV2Payload, parseSlrReviewV2Bundle } from '../lib/slrReviewV2';
import { AlertCircle, GitMerge } from 'lucide-react';
import { createSampleClinicalBundle } from './import/sampleClinicalBundle';
import { ImportBundlePreviewCard } from './import/ImportBundlePreviewCard';

const ImportWorkflow = ({ onNavigate }) => {
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');
  const [isParsing, setIsParsing] = useState(false);

  const handleFileChange = async (e) => {
    const selected = e.target.files?.[0];
    setFile(selected || null);
    setError('');
    setPreview(null);
    if (!selected) return;

    setIsParsing(true);
    try {
      const pkg = await decompressSlrPackage(selected);
      const rawParsed = pkg.payload;
      const parsedData = isSlrReviewV2Payload(rawParsed) ? await parseSlrReviewV2Bundle(rawParsed) : rawParsed;
      if (!parsedData.papers || !Array.isArray(parsedData.papers) || parsedData.papers.length === 0) {
        setError('Invalid file format or empty papers list.');
        return;
      }
      if (!Object.keys(parsedData.papers[0]).includes('Paper_ID')) {
        setError('The papers must contain a "Paper_ID" attribute.');
        return;
      }
      const metadata = {
        ...(parsedData.metadata || {}),
        hasEmbeddedPdfs: pkg.hasEmbeddedPdfs || Boolean(parsedData.metadata?.hasEmbeddedPdfs),
        embeddedPdfCount: pkg.pdfs.size || parsedData.metadata?.embeddedPdfCount || 0,
      };
      setPreview({ parsedData: { ...parsedData, metadata }, pdfs: pkg.pdfs, isV2: metadata.format === 'slr-review' });
    } catch (err) {
      setError(`Error reading bundle: ${err.message}`);
    } finally {
      setIsParsing(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!file || !preview) {
      setError('Please select a valid .slr-review v2.0 bundle.');
      return;
    }
    try {
      const { parsedData, pdfs } = preview;
      const session = await StorageService.createSession(file.name, parsedData.papers, parsedData.metadata || {});
      if (pdfs && pdfs.size > 0) {
        await StorageService.saveSessionPdfBlobs(session.id, pdfs);
      }
      onNavigate('prescreen', { sessionId: session.id });
    } catch (err) {
      setError(`Failed to import session: ${err.message}`);
    }
  };

  const handleLoadSample = () => {
    setError('');
    setFile({ name: 'sample_clinical_pico_v2.slr-review' });
    setPreview({ parsedData: createSampleClinicalBundle(), isV2: true });
  };

  const v2Meta = preview?.isV2 ? preview.parsedData.metadata : null;
  const stageMeta = v2Meta ? getStageMeta(v2Meta.stage) : null;

  return (
    <div className="container mx-auto px-4 mt-4 max-w-3xl">
      <div className="flex flex-wrap justify-between items-center gap-3 mb-6">
        <div>
          <h2 className="text-2xl font-extrabold tracking-tight text-foreground">Import Blinded Review Bundle</h2>
          <p className="text-xs text-muted-foreground mt-1">
            Load a Track A <code className="font-mono">.slr-review</code> v2.0 bundle exported from SLR Workbench.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" className="px-3.5 py-2 border border-primary/40 bg-primary/10 text-primary rounded-xl text-xs font-bold hover:bg-primary/20 transition-colors cursor-pointer" onClick={handleLoadSample}>
            Try Sample Clinical v2.0 Bundle
          </button>
          <button type="button" className="px-3.5 py-2 border border-border rounded-xl text-xs font-bold hover:bg-secondary transition-colors cursor-pointer flex items-center gap-1.5" onClick={() => onNavigate('consensus')}>
            <GitMerge className="w-3.5 h-3.5 text-primary" />
            Consensus & IRR Merge
          </button>
          <button type="button" className="px-3.5 py-2 border border-border rounded-xl text-xs font-bold hover:bg-secondary transition-colors cursor-pointer" onClick={() => onNavigate('dashboard')}>
            Back to Dashboard
          </button>
        </div>
      </div>

      <div className="bg-card rounded-2xl shadow-sm border border-border p-6">
        {error && (
          <div className="bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 text-rose-700 dark:text-rose-300 px-4 py-3 rounded-xl text-xs font-semibold flex items-center gap-2 mb-4">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label htmlFor="slrFile" className="block text-sm font-bold mb-2">
              Select SLR-Magic v2.0 Review Bundle (.slr-review)
            </label>
            <input
              type="file"
              className="block w-full text-sm text-muted-foreground file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-xs file:font-bold file:bg-primary/10 file:text-primary hover:file:bg-primary/20 border border-border rounded-xl cursor-pointer"
              id="slrFile"
              accept=".slr-review,.slr,.json,.gz,.zip,application/json,application/zip"
              onChange={handleFileChange}
            />
            <p className="mt-2 text-xs text-muted-foreground">
              Supports blinded Track A <code className="font-mono">.slr-review</code> v2.0 bundles (Stages 1–4) with SHA-256 tamper verification.
            </p>
          </div>

          {isParsing && (
            <div className="p-4 rounded-xl border border-border bg-muted/30 text-xs font-semibold text-muted-foreground">
              Validating bundle schema and SHA-256 digest...
            </div>
          )}

          <ImportBundlePreviewCard
            v2Meta={v2Meta}
            stageMeta={stageMeta}
            paperCount={preview?.parsedData?.papers?.length || 0}
          />

          <button type="submit" disabled={!preview || isParsing} className="px-5 py-2.5 bg-blue-600 text-white font-bold text-sm rounded-xl hover:bg-blue-700 transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer">
            Start Blinded Review
          </button>
        </form>
      </div>
    </div>
  );
};

export default ImportWorkflow;
