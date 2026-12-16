import React, { useState, useEffect } from 'react';
import { StorageService } from '../StorageService';
import { getStageMeta, resolveStageQaRubric } from '../lib/slrReviewV2';
import { ShieldCheck } from 'lucide-react';
import { LegacyProtocolDetails, V2ProtocolDetails } from './prescreen/ProtocolCriteriaCards';

const PreScreen = ({ sessionId, onNavigate }) => {
  const [session, setSession] = useState(null);

  useEffect(() => {
    const loadData = async () => {
      const s = await StorageService.getSession(sessionId);
      if (s) {
        setSession(s);
      } else {
        onNavigate('dashboard');
      }
    };
    loadData();
  }, [sessionId, onNavigate]);

  if (!session) return <div className="p-8 text-center text-xs text-muted-foreground">Loading research context...</div>;

  const metadata = session.metadata || {};
  const isV2 = metadata.format === 'slr-review' && metadata.protocol;
  const protocol = metadata.protocol || null;
  const stage = Number(metadata.stage || 1);
  const stageMeta = isV2 ? getStageMeta(stage) : null;

  const projectName = session.projectName || metadata.project_name || metadata.projectName || 'Not specified';
  const poolType = session.poolType || metadata.pool_type || metadata.poolType || 'CAL_Pool_A';
  const qaRules = isV2 ? resolveStageQaRubric(protocol) : metadata.qa_rules || metadata.qaRules || [];

  const isPoolB = poolType === 'CAL_Pool_B' || poolType === 'pool_b';
  const isPoolC = poolType === 'CAL_Pool_C' || poolType === 'pool_c' || poolType === 'QC_Batch';

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 pb-12">
      <div className="flex flex-wrap justify-between items-center gap-3 mb-5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-bold tracking-tight text-foreground">
              Research Context & Pre-Screen
            </h2>
            <span className="px-2.5 py-0.5 text-xs font-semibold rounded-md bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300 border border-blue-200/70 dark:border-blue-800/60">
              {isV2 ? stageMeta.label : poolType}
            </span>
            {isV2 && metadata.sha256Verified && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/60 text-xs font-semibold">
                <ShieldCheck className="w-3.5 h-3.5" />
                Blinded SHA-256 Verified
              </span>
            )}
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            Review the frozen protocol criteria before starting blinded Track A evaluation.
          </p>
        </div>
        <button
          type="button"
          className="px-3 py-1.5 border border-border text-foreground hover:bg-secondary rounded-md text-xs font-medium transition-colors cursor-pointer"
          onClick={() => onNavigate('dashboard')}
        >
          Back to Dashboard
        </button>
      </div>

      <div className="grid grid-cols-1 gap-5 mb-5">
        <div className="bg-card rounded-lg border border-border p-5 space-y-5">
          <div className="flex flex-wrap justify-between gap-3">
            <div>
              <h3 className="text-xs font-semibold text-blue-600 dark:text-blue-400 uppercase tracking-wider mb-0.5">
                Project & Protocol
              </h3>
              <p className="text-foreground font-semibold text-base leading-snug">{projectName}</p>
            </div>
            {isV2 && (
              <div className="flex flex-wrap gap-1.5 text-xs">
                <span className="px-2 py-1 rounded-md bg-secondary border border-border font-mono font-medium">
                  Slot: {metadata.reviewerSlotId}
                </span>
                <span className="px-2 py-1 rounded-md bg-secondary border border-border font-mono font-medium">
                  Protocol v{protocol.version} ({protocol.status})
                </span>
                {protocol.frozenHash && (
                  <span className="px-2 py-1 rounded-md bg-secondary border border-border font-mono text-muted-foreground">
                    Hash: {protocol.frozenHash.slice(0, 12)}…
                  </span>
                )}
              </div>
            )}
          </div>

          {isV2 ? (
            <V2ProtocolDetails protocol={protocol} stage={stage} qaRules={qaRules} />
          ) : (
            <LegacyProtocolDetails metadata={metadata} isPoolB={isPoolB} isPoolC={isPoolC} qaRules={qaRules} />
          )}
        </div>

        <div className="bg-card rounded-lg border border-border p-4 flex flex-col md:flex-row justify-between items-center gap-3">
          <div>
            <h3 className="text-[13px] font-semibold text-foreground">Ready to begin?</h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Evaluate {session.papers?.length || 0} blinded papers sequentially using Track A governance.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('review', { sessionId })}
            className="w-full md:w-auto px-4 py-2 bg-primary hover:opacity-90 text-primary-foreground font-semibold rounded-md transition-all text-xs flex items-center justify-center gap-2 cursor-pointer"
          >
            Start Blinded Review
          </button>
        </div>
      </div>
    </div>
  );
};

export default PreScreen;
