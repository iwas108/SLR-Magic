import { useState, useEffect, useCallback } from 'react';
import { StorageService } from '../StorageService';
import { decompressSlrPackage, compressSlr, compressSlrPackage } from '../lib/slrCompression';
import {
  exportSlrReviewV2Bundle,
  isSlrReviewV2Payload,
  parseSlrReviewV2Bundle,
} from '../lib/slrReviewV2';

export function useDashboardSessions(onNavigate) {
  const [sessions, setSessions] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPool, setSelectedPool] = useState('All');
  const [sortField, setSortField] = useState('lastModified');
  const [sortOrder, setSortOrder] = useState('desc');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(5);
  const [updatingSessionId, setUpdatingSessionId] = useState(null);
  const [showExportModal, setShowExportModal] = useState(false);
  const [exportSessionId, setExportSessionId] = useState(null);
  const [reviewerNameInput, setReviewerNameInput] = useState('');
  const [generatedSuffix, setGeneratedSuffix] = useState('');
  const [stripPdfsOnExport, setStripPdfsOnExport] = useState(true);
  const [compressOnExport, setCompressOnExport] = useState(true);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [isUploading, setIsUploading] = useState(false);

  const loadSessions = useCallback(async () => {
    const data = await StorageService.getSessions();
    setSessions(data);
  }, []);

  useEffect(() => {
    let active = true;
    StorageService.getSessions().then((data) => {
      if (active) setSessions(data);
    });
    return () => {
      active = false;
    };
  }, []);

  const processAndImportFile = async (file) => {
    if (!file) return;
    setUploadError('');
    setIsUploading(true);
    try {
      const pkg = await decompressSlrPackage(file);
      const rawParsed = pkg.payload;
      const parsedData = isSlrReviewV2Payload(rawParsed)
        ? await parseSlrReviewV2Bundle(rawParsed)
        : rawParsed;

      if (!parsedData.papers || !Array.isArray(parsedData.papers) || parsedData.papers.length === 0) {
        setUploadError('Invalid file format or empty papers array.');
        return;
      }
      if (!Object.keys(parsedData.papers[0]).includes('Paper_ID')) {
        setUploadError('The papers must contain a "Paper_ID" attribute.');
        return;
      }

      const metadata = {
        ...(parsedData.metadata || {}),
        hasEmbeddedPdfs: pkg.hasEmbeddedPdfs || Boolean(parsedData.metadata?.hasEmbeddedPdfs),
        embeddedPdfCount: pkg.pdfs.size || parsedData.metadata?.embeddedPdfCount || 0,
      };
      const session = await StorageService.createSession(
        file.name,
        parsedData.papers,
        metadata
      );
      if (pkg.pdfs && pkg.pdfs.size > 0) {
        await StorageService.saveSessionPdfBlobs(session.id, pkg.pdfs);
      }
      onNavigate('prescreen', { sessionId: session.id });
    } catch (err) {
      setUploadError(`Error reading bundle: ${err.message}`);
    } finally {
      setIsUploading(false);
    }
  };

  const handleUpdateSlrFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file || !updatingSessionId) return;
    try {
      const pkg = await decompressSlrPackage(file);
      const rawParsed = pkg.payload;
      const parsedData = isSlrReviewV2Payload(rawParsed)
        ? await parseSlrReviewV2Bundle(rawParsed)
        : rawParsed;
      if (!parsedData.papers || !Array.isArray(parsedData.papers) || parsedData.papers.length === 0) {
        alert('Invalid file format or empty papers array.');
        return;
      }
      if (!parsedData.papers[0]?.Paper_ID) {
        alert('The papers must contain a "Paper_ID" attribute.');
        return;
      }
      if (
        window.confirm(
          'Update this session with new bundle data? Existing review progress on matching Paper_IDs will be preserved.'
        )
      ) {
        await StorageService.updateSessionData(updatingSessionId, {
          ...(parsedData.metadata || {}),
          ...(pkg.hasEmbeddedPdfs ? { hasEmbeddedPdfs: true, embeddedPdfCount: pkg.pdfs.size } : {}),
        }, parsedData.papers);
        if (pkg.pdfs && pkg.pdfs.size > 0) {
          await StorageService.saveSessionPdfBlobs(updatingSessionId, pkg.pdfs);
        }
        await loadSessions();
      }
    } catch (err) {
      alert(`Error reading bundle: ${err.message}`);
    } finally {
      setUpdatingSessionId(null);
    }
  };

  const handleDelete = async (sessionId) => {
    if (
      window.confirm(
        'Are you sure you want to delete this session? All associated papers and review progress will be permanently deleted.'
      )
    ) {
      await StorageService.deleteSession(sessionId);
      await loadSessions();
    }
  };

  const handleExport = (sessionId) => {
    const target = sessions.find((s) => s.id === sessionId);
    setExportSessionId(sessionId);
    setReviewerNameInput(
      target?.metadata?.reviewerSlotId || localStorage.getItem('slr_reviewer_identity') || ''
    );
    setGeneratedSuffix(Math.floor(0x1000 + Math.random() * 0xf000).toString(16));
    setShowExportModal(true);
  };

  const activeExportSession = sessions.find((s) => s.id === exportSessionId);
  const isExportingV2 =
    activeExportSession?.metadata?.format === 'slr-review' &&
    Boolean(activeExportSession?.metadata?.originalBundle);
  const exportSessionHasPdfs = Boolean(activeExportSession?.metadata?.hasEmbeddedPdfs);

  const handleConfirmExport = async (forceStripPdfs = null) => {
    const namePart = reviewerNameInput.trim();
    if (!namePart) {
      alert('Reviewer ID cannot be empty.');
      return;
    }

    const reviewerName = isExportingV2
      ? namePart
      : /^[a-zA-Z0-9_]+_[a-fA-F0-9]{4}$/.test(namePart)
        ? namePart
        : `${namePart.replace(/_[a-fA-F0-9]{4}$/, '')}_${generatedSuffix}`;

    const shouldStrip = forceStripPdfs !== null ? forceStripPdfs : stripPdfsOnExport;

    try {
      localStorage.setItem('slr_reviewer_identity', reviewerName);
      setShowExportModal(false);

      const session = sessions.find((s) => s.id === exportSessionId);
      let blob;
      let outName = session.filename;

      if (session?.metadata?.format === 'slr-review' && session?.metadata?.originalBundle) {
        const sessionPapers = await StorageService.getPapersForSession(exportSessionId);
        const jsonV2 = await exportSlrReviewV2Bundle(session, sessionPapers, reviewerName, undefined, {
          stripPdfs: shouldStrip,
        });
        const pdfsMap = !shouldStrip && exportSessionHasPdfs
          ? await StorageService.getSessionPdfBlobs(exportSessionId)
          : null;
        blob = await compressSlrPackage({
          payload: jsonV2,
          compress: compressOnExport,
          pdfs: pdfsMap,
          format: 'slr-review',
        });
        const prefix = forceStripPdfs === true ? 'publication_' : 'reviewed_';
        outName = outName.toLowerCase().endsWith('.slr-review')
          ? `${prefix}${outName}`
          : `${prefix}${outName.replace(/\.(?:slr|json|gz|zip)$/i, '')}.slr-review`;
      } else {
        const payload = await StorageService.exportSession(exportSessionId, reviewerName);
        blob = await compressSlr(payload);
        outName = outName.toLowerCase().endsWith('.slr') ? `reviewed_${outName}` : `reviewed_${outName}.slr`;
      }

      const link = document.createElement('a');
      const url = URL.createObjectURL(blob);
      link.setAttribute('href', url);
      link.setAttribute('download', outName);
      link.style.visibility = 'hidden';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      alert(`Export failed: ${err.message}`);
    }
  };

  const handleSort = (field) => {
    if (sortField === field) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortOrder('asc');
    }
  };

  const filteredSessions = sessions.filter((session) => {
    const q = searchQuery.toLowerCase();
    const matchesSearch =
      (session.projectName || '').toLowerCase().includes(q) ||
      (session.filename || '').toLowerCase().includes(q) ||
      (session.metadata?.reviewerSlotId || '').toLowerCase().includes(q);
    const matchesPool = selectedPool === 'All' || session.poolType === selectedPool;
    return matchesSearch && matchesPool;
  });

  const sortedSessions = [...filteredSessions].sort((a, b) => {
    const valueOf = (s) => {
      if (sortField === 'projectName') return (s.projectName || '').toLowerCase();
      if (sortField === 'poolType') return (s.poolType || '').toLowerCase();
      if (sortField === 'totalPapers') return s.totalPapers || 0;
      if (sortField === 'progress') return s.totalPapers > 0 ? s.completedPapers / s.totalPapers : 0;
      if (sortField === 'importedAt') return s.importedAt || 0;
      return s.lastModified || 0;
    };
    const aVal = valueOf(a);
    const bVal = valueOf(b);
    if (aVal < bVal) return sortOrder === 'asc' ? -1 : 1;
    if (aVal > bVal) return sortOrder === 'asc' ? 1 : -1;
    return 0;
  });

  const totalItems = sortedSessions.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedSessions = sortedSessions.slice((safePage - 1) * pageSize, safePage * pageSize);

  return {
    sessions,
    searchQuery,
    setSearchQuery,
    selectedPool,
    setSelectedPool,
    currentPage: safePage,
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
  };
}
