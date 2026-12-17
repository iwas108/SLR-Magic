import React, { useState, useMemo } from 'react';
import { decompressSlr } from '../lib/slrCompression';
import {
  buildConsensusWorkspace,
  buildSignedConsensusBundleV2,
  validateReviewerBundlesForMerge,
} from '../lib/consensusV2';
import { GitMerge, CheckCircle2, Download } from 'lucide-react';
import { ConsensusBundleLoader } from './consensus/ConsensusBundleLoader';
import { ConsensusIrrHeader } from './consensus/ConsensusIrrHeader';
import { ConsensusAdjudicationCard } from './consensus/ConsensusAdjudicationCard';
import { buildConsensusIrrCsv } from '../lib/consensus/irrCsvExport';

const ConsensusWorkbench = ({ onNavigate }) => {
  const [loadedFiles, setLoadedFiles] = useState([]);
  const [error, setError] = useState('');
  const [resolutions, setResolutions] = useState({});
  const [filterMode, setFilterMode] = useState('ALL');
  const [chairReviewerId, setChairReviewerId] = useState('consensus-chair');
  const [exportDigest, setExportDigest] = useState('');

  const handleFilesAdded = async (fileList) => {
    setError('');
    setExportDigest('');
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    try {
      const nextEntries = [...loadedFiles];
      for (const file of files) {
        const parsed = await decompressSlr(file);
        nextEntries.push({ name: file.name, bundle: parsed });
      }
      if (nextEntries.length >= 2) {
        validateReviewerBundlesForMerge(nextEntries.map((e) => e.bundle));
      }
      setLoadedFiles(nextEntries);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleRemoveFile = (idx) => {
    setError('');
    setExportDigest('');
    setLoadedFiles((prev) => prev.filter((_, i) => i !== idx));
  };

  const workspaceState = useMemo(() => {
    if (loadedFiles.length < 2) return { workspace: null, validationError: null };
    try {
      const validated = validateReviewerBundlesForMerge(loadedFiles.map((f) => f.bundle));
      return { workspace: buildConsensusWorkspace(validated), validationError: null };
    } catch (err) {
      return { workspace: null, validationError: err.message };
    }
  }, [loadedFiles]);

  const workspace = workspaceState.workspace;
  const activeError = error || workspaceState.validationError;

  const updateRowResolution = (paperId, patch, baseRow) => {
    setExportDigest('');
    setResolutions((prev) => {
      const current = prev[paperId] || baseRow.initialResolution;
      return { ...prev, [paperId]: { ...current, ...patch } };
    });
  };

  const unresolvedCount = useMemo(() => {
    if (!workspace) return 0;
    return workspace.rows.filter((row) => {
      if (row.status !== 'DISAGREEMENT') return false;
      const res = resolutions[row.paperId] || row.initialResolution;
      return !res?.decision || !String(res?.rationale || '').trim();
    }).length;
  }, [workspace, resolutions]);

  const incompleteCount = useMemo(() => {
    if (!workspace) return 0;
    return workspace.rows.filter((r) => r.status === 'INCOMPLETE').length;
  }, [workspace]);

  const filteredRows = useMemo(() => {
    if (!workspace) return [];
    if (filterMode === 'ALL') return workspace.rows;
    return workspace.rows.filter((r) => r.status === filterMode);
  }, [workspace, filterMode]);

  const handleExportIrrCsv = () => {
    if (!workspace) return;
    const csv = buildConsensusIrrCsv(workspace, resolutions);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${workspace.projectId}_stage${workspace.stage}_irr.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleSignAndExport = () => {
    if (!workspace) return;
    setError('');
    try {
      const { bundle, json } = buildSignedConsensusBundleV2({
        workspace,
        resolutions,
        chairReviewerId,
      });
      setExportDigest(bundle.bundleSha256);

      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${workspace.projectId}_stage${workspace.stage}_consensus.slr-review-consensus`;
      a.style.visibility = 'hidden';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 pb-12 space-y-5">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <div>
          <h2 className="text-lg font-bold tracking-tight flex items-center gap-2">
            <GitMerge className="w-5 h-5 text-primary" />
            Track A Consensus &amp; Inter-Rater Reliability (IRR)
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Load 2 or more completed <code className="font-mono">.slr-review</code> v2.0 files to compute Cohen&apos;s / Fleiss&apos; &kappa;, adjudicate disagreements, and sign a <code className="font-mono">.slr-review-consensus</code> bundle.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('dashboard')}
          className="px-3 py-1.5 border border-border rounded-md text-xs font-medium hover:bg-secondary cursor-pointer"
        >
          Back to Dashboard
        </button>
      </div>

      <ConsensusBundleLoader
        loadedFiles={loadedFiles}
        activeError={activeError}
        onFilesAdded={handleFilesAdded}
        onRemoveFile={handleRemoveFile}
      />

      {workspace && (
        <>
          <ConsensusIrrHeader workspace={workspace} />

          <div className="bg-card border border-border rounded-lg p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <h3 className="text-[13px] font-semibold">2. Disagreement Adjudication ({filteredRows.length} papers)</h3>
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: 'ALL', label: `All (${workspace.rows.length})` },
                  { id: 'DISAGREEMENT', label: `Disagreements (${workspace.disagreementPaperIds.length})` },
                  { id: 'UNANIMOUS', label: `Unanimous (${workspace.unanimousPaperIds.length})` },
                  { id: 'INCOMPLETE', label: `Incomplete (${incompleteCount})` },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilterMode(tab.id)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
                      filterMode === tab.id
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-secondary text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={handleExportIrrCsv}
                  className="px-2.5 py-1 rounded-md text-xs font-medium border border-border hover:bg-secondary cursor-pointer inline-flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export IRR CSV
                </button>
              </div>
            </div>

            {incompleteCount > 0 && (
              <div className="p-2.5 rounded-md border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-xs">
                {incompleteCount} paper(s) have incomplete reviewer decisions and still need missing reviewer submissions or manual adjudication.
              </div>
            )}

            <div className="space-y-3">
              {filteredRows.map((row) => (
                <ConsensusAdjudicationCard
                  key={row.paperId}
                  stage={workspace.stage}
                  protocol={workspace.protocol}
                  row={row}
                  resolution={resolutions[row.paperId] || row.initialResolution}
                  onUpdateResolution={updateRowResolution}
                />
              ))}
            </div>
          </div>

          <div className="bg-card border border-border rounded-lg p-4 flex flex-col md:flex-row items-start md:items-end justify-between gap-4">
            <div className="space-y-1.5 flex-1 max-w-md">
              <h3 className="text-[13px] font-semibold">3. Sign &amp; Export Track A Consensus</h3>
              <label className="block text-xs font-semibold uppercase text-muted-foreground">
                Adjudication Chair ID
              </label>
              <input
                type="text"
                value={chairReviewerId}
                onChange={(e) => setChairReviewerId(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-border bg-background rounded-md text-xs font-mono outline-none"
              />
              {unresolvedCount > 0 && (
                <p className="text-xs text-amber-600 font-medium">
                  {unresolvedCount} disagreement(s) still require a decision and rationale.
                </p>
              )}
              {exportDigest && (
                <div className="p-2 rounded-md bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/40 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span className="font-mono truncate">SHA-256: {exportDigest}</span>
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={unresolvedCount > 0 || !chairReviewerId.trim()}
              onClick={handleSignAndExport}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-md text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Sign &amp; Export .slr-review-consensus
            </button>
          </div>
        </>
      )}
    </div>
  );
};

export default ConsensusWorkbench;
