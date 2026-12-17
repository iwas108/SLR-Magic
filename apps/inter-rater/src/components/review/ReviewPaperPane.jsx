import React from 'react';
import PdfViewer from '../PdfViewer';

export function ReviewPaperPane({
  activeLeftTab,
  onSelectTab,
  showPdfTab,
  isV2,
  stage,
  protocol,
  ecRules,
  qaRules,
  activePaper,
  activePaperPdf,
  pdfJumpTarget,
  onAttachLocalPdf,
  isEvaluationOpen,
  onOpenEvaluation,
}) {
  const tabClass = (id) =>
    `py-1.5 px-2.5 rounded-md text-xs font-medium text-left border cursor-pointer ${
      activeLeftTab === id
        ? 'bg-primary/10 border-primary/30 text-primary font-semibold'
        : 'border-transparent text-muted-foreground hover:bg-accent'
    }`;

  return (
    <>
      <div className="w-36 bg-muted/30 border-r border-border p-2.5 flex flex-col gap-1 shrink-0">
        <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider px-2 mb-1">
          Workspace Tabs
        </div>

        <button type="button" onClick={() => onSelectTab('abstract')} className={tabClass('abstract')}>
          Abstract &amp; Metadata
        </button>

        {showPdfTab && (
          <button type="button" onClick={() => onSelectTab('pdf')} className={tabClass('pdf')}>
            PDF Reader
          </button>
        )}

        {(ecRules.length > 0 || (isV2 && protocol)) && (
          <button type="button" onClick={() => onSelectTab('criteria')} className={tabClass('criteria')}>
            Criteria
          </button>
        )}

        {isV2 && stage === 3 && (
          <button type="button" onClick={() => onSelectTab('qaRulesPreview')} className={tabClass('qaRulesPreview')}>
            QA Rubric
          </button>
        )}

        {isV2 && stage === 4 && (
          <button type="button" onClick={() => onSelectTab('codebookPreview')} className={tabClass('codebookPreview')}>
            Codebook Schema
          </button>
        )}
      </div>

      <div className="flex-1 min-h-0 flex flex-col overflow-hidden p-4 relative">
        <div className="flex-1 min-h-0 overflow-y-auto pr-1">
          {showPdfTab && (
            <div className="h-full min-h-[450px]" style={{ display: activeLeftTab === 'pdf' ? 'block' : 'none' }}>
              <PdfViewer
                key={activePaper.Paper_ID}
                url={activePaper.standard_metadata?.PDF_Link}
                base64={activePaper.standard_metadata?.PDF_Base64}
                bytes={activePaperPdf?.bytes}
                embeddedName={activePaperPdf?.fileName}
                targetPage={pdfJumpTarget?.pageNumber ?? null}
                highlightQuote={pdfJumpTarget?.quoteText ?? ''}
                targetNonce={pdfJumpTarget?.nonce ?? 0}
                onAttachLocalPdf={onAttachLocalPdf}
              />
            </div>
          )}

          {activeLeftTab === 'abstract' && (
            <div className="space-y-3.5">
              <div className="bg-muted/30 border border-border rounded-lg p-4 space-y-2.5">
                <h3 className="text-[15px] font-bold text-foreground leading-snug">
                  {activePaper.standard_metadata?.Title || 'No Title Available'}
                </h3>
                <div className="border-t border-border pt-2.5 space-y-1.5 text-xs">
                  <div className="flex gap-2">
                    <span className="w-16 shrink-0 font-semibold text-muted-foreground uppercase">Paper ID</span>
                    <span className="font-mono break-all">{activePaper.Paper_ID}</span>
                  </div>
                  {activePaper.standard_metadata?.Year && (
                    <div className="flex gap-2">
                      <span className="w-16 shrink-0 font-semibold text-muted-foreground uppercase">Year</span>
                      <span>{activePaper.standard_metadata.Year}</span>
                    </div>
                  )}
                  {activePaper.standard_metadata?.DOI && (
                    <div className="flex gap-2">
                      <span className="w-16 shrink-0 font-semibold text-muted-foreground uppercase">DOI</span>
                      <span className="font-mono select-all break-all">{activePaper.standard_metadata.DOI}</span>
                    </div>
                  )}
                </div>
              </div>
              <div className="text-[13px] text-foreground/90 leading-relaxed whitespace-pre-wrap p-4 bg-muted/30 rounded-lg border border-border">
                <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-1.5">
                  Abstract
                </h4>
                {activePaper.standard_metadata?.Abstract || 'No abstract content is available for this paper.'}
              </div>
            </div>
          )}

          {activeLeftTab === 'criteria' && (
            <div className="space-y-3.5">
              {isV2 && protocol?.inclusionCriteria?.length > 0 && (
                <div className="space-y-1.5">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-600">
                    Inclusion Criteria
                  </h3>
                  {protocol.inclusionCriteria.map((ic) => (
                    <div key={ic.id} className="p-3.5 bg-muted/30 border border-border rounded-lg text-xs">
                      <span className="font-mono font-bold mr-2">{ic.id}</span>
                      {ic.text}
                    </div>
                  ))}
                </div>
              )}
              <div className="space-y-1.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-rose-600">
                  Exclusion Criteria
                </h3>
                {(isV2
                  ? (protocol?.exclusionCriteria || []).map((c) => ({ code: c.id, description: c.text }))
                  : ecRules
                ).map((rule, idx) => (
                  <div key={idx} className="p-3.5 bg-muted/30 border border-border rounded-lg text-xs">
                    <span className="inline-block px-2 py-0.5 bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300 font-mono font-bold rounded mr-2">
                      {rule.code}
                    </span>
                    {rule.description}
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeLeftTab === 'qaRulesPreview' && (
            <div className="space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider">Stage 3 QA Rubric</h3>
              {qaRules.map((rule) => (
                <div key={rule.code} className="p-3.5 bg-muted/30 border border-border rounded-lg text-xs space-y-1">
                  <div className="font-semibold">
                    <span className="font-mono text-primary mr-2">{rule.code}</span>
                    {rule.title}
                  </div>
                  <p className="text-muted-foreground">{rule.rubric}</p>
                </div>
              ))}
            </div>
          )}

          {activeLeftTab === 'codebookPreview' && protocol && (
            <div className="space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider">
                Stage 4 Codebook Schema v{protocol.codebook.version}
              </h3>
              {protocol.codebook.fields.map((field) => (
                <div key={field.key} className="p-3.5 bg-muted/30 border border-border rounded-lg text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">{field.label}</span>
                    <span className="font-mono text-xs px-2 py-0.5 rounded bg-secondary">
                      {field.type}
                    </span>
                  </div>
                  <p className="text-muted-foreground">{field.description}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        {!isEvaluationOpen && (
          <div className="absolute bottom-4 right-4 z-30">
            <button
              type="button"
              onClick={onOpenEvaluation}
              className="flex items-center gap-2 px-4 py-2 bg-primary hover:opacity-90 text-primary-foreground font-semibold rounded-full shadow-lg cursor-pointer text-xs uppercase tracking-wider"
            >
              <span>Evaluate Paper</span>
              <kbd className="px-1.5 py-0.5 bg-black/20 rounded text-xs font-mono">Space</kbd>
            </button>
          </div>
        )}
      </div>
    </>
  );
}
