import React from 'react';

export function ReviewFooterNav({
  currentIndex,
  totalPapers,
  isValid,
  onPrevious,
  onNext,
  onComplete,
  onExitDashboard,
}) {
  return (
    <div className="bg-card border-t border-border px-4 py-2.5 flex flex-wrap justify-between items-center gap-2.5 z-40 shrink-0">
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="px-3 py-1.5 bg-secondary hover:bg-secondary/80 font-semibold rounded-md text-xs disabled:opacity-30 cursor-pointer"
          onClick={onPrevious}
          disabled={currentIndex === 0}
        >
          Previous
        </button>
        <button
          type="button"
          className="px-3 py-1.5 text-xs font-semibold border border-border rounded-md hover:bg-secondary cursor-pointer"
          onClick={onExitDashboard}
        >
          Exit to Dashboard
        </button>
      </div>

      <div className="hidden xl:flex items-center gap-2 text-xs text-muted-foreground font-medium">
        <span>[I] Include</span>
        <span>•</span>
        <span>[E] Exclude</span>
        <span>•</span>
        <span>[Space] Toggle Form</span>
        <span>•</span>
        <span>[←/→] Prev/Next</span>
      </div>

      {currentIndex === totalPapers - 1 ? (
        <button
          type="button"
          className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-md text-xs disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          onClick={onComplete}
          disabled={!isValid}
        >
          Complete Review
        </button>
      ) : (
        <button
          type="button"
          className="px-4 py-1.5 bg-primary hover:opacity-90 text-primary-foreground font-semibold rounded-md text-xs disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          onClick={onNext}
          disabled={!isValid}
        >
          Next Paper
        </button>
      )}
    </div>
  );
}

export function ProtocolCookbookModal({ isOpen, session, isV2, protocol, onClose }) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div className="bg-card rounded-xl max-w-3xl w-full p-5 shadow-2xl border border-border max-h-[85vh] flex flex-col">
        <div className="flex justify-between items-center pb-2.5 border-b border-border mb-3.5">
          <h3 className="text-sm font-bold">Protocol Cookbook Reference</h3>
          <button
            type="button"
            onClick={onClose}
            className="text-muted-foreground hover:text-foreground font-bold cursor-pointer"
          >
            ✕
          </button>
        </div>
        <div className="flex-1 overflow-y-auto space-y-3.5 text-xs">
          <div>
            <h4 className="font-bold text-primary uppercase mb-1">Project</h4>
            <p className="font-semibold text-[13px]">{session.projectName}</p>
          </div>
          {isV2 && protocol && (
            <>
              <div>
                <h4 className="font-bold text-primary uppercase mb-1">Research Questions</h4>
                {protocol.researchQuestions.map((rq) => (
                  <p key={rq.id}>
                    <strong>{rq.id}:</strong> {rq.question}
                  </p>
                ))}
              </div>
              <div>
                <h4 className="font-bold text-primary uppercase mb-1">Codebook Fields</h4>
                {protocol.codebook.fields.map((f) => (
                  <p key={f.key}>
                    <code className="font-mono">{f.key}</code> ({f.type}): {f.description}
                  </p>
                ))}
              </div>
            </>
          )}
        </div>
        <div className="pt-3 border-t border-border mt-3.5 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 bg-primary text-primary-foreground font-semibold rounded-md text-xs cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
