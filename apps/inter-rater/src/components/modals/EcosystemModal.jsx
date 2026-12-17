'use client';

import React, { useState, useEffect } from 'react';
import {
  X,
  Layers,
  Network,
  FileCode2,
  GitBranch,
  BookOpen,
} from 'lucide-react';
import {
  ECOSYSTEM_MODULES,
  ECOSYSTEM_WORKFLOW_STEPS,
  ECOSYSTEM_FILE_SPECS,
} from '../../lib/services/ecosystem-data';
import {
  EcosystemModulesTab,
  EcosystemLifecycleTab,
  EcosystemFilesTab,
} from './EcosystemTabs';

export default function EcosystemModal({
  isOpen,
  onClose,
  currentModuleId = 'slr-workbench',
}) {
  const [activeTab, setActiveTab] = useState('modules');
  const [copiedPort, setCopiedPort] = useState(null);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleCopyUrl = (url, port) => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(url);
      if (port) {
        setCopiedPort(port);
        setTimeout(() => setCopiedPort(null), 2000);
      }
    }
  };

  const currentModule = ECOSYSTEM_MODULES.find((m) => m.id === currentModuleId) || ECOSYSTEM_MODULES[0];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-black/70 backdrop-blur-sm">
      <div
        className="relative flex flex-col w-full max-w-5xl h-[88vh] bg-card border border-border rounded-xl shadow-2xl overflow-hidden text-card-foreground"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-border bg-muted/40 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center text-primary">
              <Network className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold tracking-tight">SLR Magic Architecture & Ecosystem</h2>
                <span className="px-2 py-0.5 rounded text-xs font-mono font-semibold uppercase tracking-wider bg-primary/10 text-primary border border-primary/20">
                  Ecosystem Hub
                </span>
                <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  Active: {currentModule.shortName}
                </span>
              </div>
              <p className="text-xs text-muted-foreground">
                Modular local-first architecture and specialized tools powering systematic literature review.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors cursor-pointer"
            title="Close (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-1.5 px-5 py-2 border-b border-border bg-muted/20 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('modules')}
            className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'modules'
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:text-foreground hover:bg-secondary'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Sub-Modules</span>
            <span className="px-1.5 rounded text-xs font-mono bg-background/20">
              {ECOSYSTEM_MODULES.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('lifecycle')}
            className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'lifecycle'
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:text-foreground hover:bg-secondary'
            }`}
          >
            <GitBranch className="w-3.5 h-3.5" />
            <span>Lifecycle Workflow</span>
            <span className="px-1.5 rounded text-xs font-mono bg-background/20">
              {ECOSYSTEM_WORKFLOW_STEPS.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('files')}
            className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold transition-all cursor-pointer ${
              activeTab === 'files'
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:text-foreground hover:bg-secondary'
            }`}
          >
            <FileCode2 className="w-3.5 h-3.5" />
            <span>File Formats</span>
            <span className="px-1.5 rounded text-xs font-mono bg-background/20">
              {ECOSYSTEM_FILE_SPECS.length}
            </span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {activeTab === 'modules' && (
            <EcosystemModulesTab
              currentModuleId={currentModuleId}
              copiedPort={copiedPort}
              onCopyUrl={handleCopyUrl}
            />
          )}
          {activeTab === 'lifecycle' && <EcosystemLifecycleTab />}
          {activeTab === 'files' && <EcosystemFilesTab />}
        </div>

        <div className="flex items-center justify-between px-5 py-3 border-t border-border bg-muted/40 shrink-0 text-xs text-muted-foreground">
          <div className="flex items-center gap-2">
            <BookOpen className="w-3.5 h-3.5 text-primary shrink-0" />
            <span>
              See <code className="px-1 py-0.5 rounded bg-muted font-mono text-xs text-foreground">AGENTS.md</code> and{' '}
              <code className="px-1 py-0.5 rounded bg-muted font-mono text-xs text-foreground">WORKPLAN.md</code> for architectural specs.
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-md bg-secondary hover:bg-secondary/80 text-foreground font-semibold transition-all border border-border cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
