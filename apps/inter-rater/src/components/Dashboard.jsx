import React from 'react';
import { GitMerge, Upload } from 'lucide-react';
import { useDashboardSessions } from '../hooks/useDashboardSessions';
import { SessionDropZone } from './dashboard/SessionDropZone';
import { SessionTable } from './dashboard/SessionTable';
import { ExportSessionModal } from './dashboard/ExportSessionModal';

const STAGE_FILTERS = [
  { key: 'All', label: 'All Stages' },
  { key: 'STAGE_1', label: 'Stage 1 (T&A)' },
  { key: 'STAGE_2', label: 'Stage 2 (Full-Text)' },
  { key: 'STAGE_3', label: 'Stage 3 (QA)' },
  { key: 'STAGE_4', label: 'Stage 4 (Codebook)' },
];

const Dashboard = ({ onNavigate }) => {
  const {
    sessions,
    searchQuery,
    setSearchQuery,
    selectedPool,
    setSelectedPool,
    currentPage,
    setCurrentPage,
    pageSize,
    setPageSize,
    totalItems,
    totalPages,
    paginatedSessions,
    isDragging,
    setIsDragging,
    uploadError,
    setUploadError,
    isUploading,
    showExportModal,
    setShowExportModal,
    reviewerNameInput,
    setReviewerNameInput,
    isExportingV2,
    exportSessionHasPdfs,
    stripPdfsOnExport,
    setStripPdfsOnExport,
    compressOnExport,
    setCompressOnExport,
    setUpdatingSessionId,
    processAndImportFile,
    handleUpdateSlrFileChange,
    handleDelete,
    handleExport,
    handleConfirmExport,
    handleSort,
  } = useDashboardSessions(onNavigate);

  const handleBrowseClick = () => {
    const inputEl = document.getElementById('session-board-hero-upload-input');
    if (inputEl) {
      inputEl.value = '';
      inputEl.click();
    }
  };

  const handleUpdateSlrClick = (sessionId) => {
    setUpdatingSessionId(sessionId);
    const inputEl = document.getElementById('update-slr-input');
    if (inputEl) {
      inputEl.value = '';
      inputEl.click();
    }
  };

  const totalSessions = sessions.length;
  const totalPapersCount = sessions.reduce((sum, s) => sum + (s.totalPapers || 0), 0);
  const totalCompletedPapers = sessions.reduce((sum, s) => sum + (s.completedPapers || 0), 0);
  const globalCompletionPercentage =
    totalPapersCount > 0 ? Math.round((totalCompletedPapers / totalPapersCount) * 100) : 0;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 pb-12">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-3 mb-5">
        <div>
          <h2 className="text-lg font-bold tracking-tight text-foreground">
            Track A Blinded Review Dashboard
          </h2>
          <p className="text-muted-foreground mt-0.5 text-xs">
            Offline multi-human review across Stages 1–4, SHA-256 verification, and IRR consensus signing.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="px-3 py-1.5 bg-secondary hover:bg-secondary/80 text-foreground font-semibold rounded-md border border-border transition-all flex items-center gap-1.5 text-xs cursor-pointer"
            onClick={() => onNavigate('consensus')}
          >
            <GitMerge className="w-3.5 h-3.5 text-primary" />
            Consensus & IRR Merge
          </button>
          <button
            type="button"
            className="px-3.5 py-1.5 bg-primary hover:opacity-90 text-primary-foreground font-semibold rounded-md transition-all flex items-center gap-1.5 text-xs cursor-pointer"
            onClick={() => onNavigate('import')}
          >
            <Upload className="w-3.5 h-3.5" />
            Import .slr-review
          </button>
        </div>
      </div>

      <input
        type="file"
        id="session-board-hero-upload-input"
        className="hidden"
        accept=".slr-review,.slr,.json,.gz,.zip,application/json,application/zip"
        onChange={(e) => e.target.files?.[0] && processAndImportFile(e.target.files[0])}
      />

      <SessionDropZone
        hasSessions={totalSessions > 0}
        isDragging={isDragging}
        isUploading={isUploading}
        uploadError={uploadError}
        onClearError={() => setUploadError('')}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!isDragging) setIsDragging(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsDragging(false);
          if (e.dataTransfer.files?.[0]) processAndImportFile(e.dataTransfer.files[0]);
        }}
        onBrowseClick={handleBrowseClick}
        onNavigateConsensus={() => onNavigate('consensus')}
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        <div className="bg-card p-4.5 rounded-lg border border-border">
          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Active Sessions</p>
          <h3 className="text-lg font-bold text-foreground mt-0.5">{totalSessions}</h3>
        </div>
        <div className="bg-card p-4.5 rounded-lg border border-border">
          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Total Papers</p>
          <h3 className="text-lg font-bold text-foreground mt-0.5">{totalPapersCount}</h3>
        </div>
        <div className="bg-card p-4.5 rounded-lg border border-border">
          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Completed Reviews</p>
          <h3 className="text-lg font-bold text-foreground mt-0.5">{totalCompletedPapers}</h3>
        </div>
        <div className="bg-card p-4.5 rounded-lg border border-border">
          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Overall Progress</p>
          <h3 className="text-lg font-bold text-foreground mt-0.5">{globalCompletionPercentage}%</h3>
        </div>
      </div>

      <div className="bg-card border border-border rounded-lg p-4 mb-5 flex flex-col lg:flex-row gap-3 items-center justify-between">
        <input
          type="text"
          placeholder="Search projects, filenames, or reviewer slots..."
          className="w-full lg:w-80 px-3 py-1.5 border border-border bg-background text-foreground placeholder:text-muted-foreground rounded-md focus:ring-2 focus:ring-primary/20 outline-none text-[13px]"
          value={searchQuery}
          onChange={(e) => {
            setSearchQuery(e.target.value);
            setCurrentPage(1);
          }}
        />

        <div className="flex flex-wrap items-center gap-1.5 w-full lg:w-auto">
          <span className="text-xs font-medium text-muted-foreground mr-1">Filter Stage:</span>
          {STAGE_FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => {
                setSelectedPool(f.key);
                setCurrentPage(1);
              }}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-all cursor-pointer ${
                selectedPool === f.key
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-secondary hover:bg-secondary/80 text-muted-foreground'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <SessionTable
        paginatedSessions={paginatedSessions}
        totalItems={totalItems}
        totalPages={totalPages}
        safePage={currentPage}
        pageSize={pageSize}
        onPageSizeChange={(sz) => {
          setPageSize(sz);
          setCurrentPage(1);
        }}
        onPageChange={setCurrentPage}
        onSort={handleSort}
        onResume={(sessionId) => onNavigate('prescreen', { sessionId })}
        onExport={handleExport}
        onUpdateClick={handleUpdateSlrClick}
        onDelete={handleDelete}
      />

      <ExportSessionModal
        isOpen={showExportModal}
        isExportingV2={isExportingV2}
        hasEmbeddedPdfs={exportSessionHasPdfs}
        stripPdfsOnExport={stripPdfsOnExport}
        onStripPdfsChange={setStripPdfsOnExport}
        compressOnExport={compressOnExport}
        onCompressChange={setCompressOnExport}
        reviewerNameInput={reviewerNameInput}
        onReviewerNameChange={setReviewerNameInput}
        onClose={() => setShowExportModal(false)}
        onConfirm={handleConfirmExport}
      />

      <input
        type="file"
        id="update-slr-input"
        className="hidden"
        accept=".slr-review,.slr,.json,.gz,.zip,application/json,application/zip"
        onChange={handleUpdateSlrFileChange}
      />
    </div>
  );
};

export default Dashboard;
