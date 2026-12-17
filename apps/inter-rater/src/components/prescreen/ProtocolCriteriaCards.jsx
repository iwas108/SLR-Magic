import React from 'react';

export const V2ProtocolDetails = ({ protocol, stage, qaRules }) => (
  <>
    <div>
      <h3 className="text-xs font-semibold text-blue-600 dark:text-blue-400 uppercase tracking-wider mb-2">
        Research Questions ({(protocol.researchQuestions || []).length})
      </h3>
      <div className="space-y-1.5">
        {(protocol.researchQuestions || []).map((rq) => (
          <div key={rq.id} className="p-3.5 bg-muted/40 rounded-lg border border-border flex gap-2 text-xs">
            <span className="font-mono font-bold text-primary shrink-0">{rq.id}</span>
            <span className="text-foreground">{rq.question}</span>
          </div>
        ))}
      </div>
    </div>

    <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
      <div>
        <h3 className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider mb-2">
          Inclusion Criteria ({(protocol.inclusionCriteria || []).length})
        </h3>
        <div className="space-y-1.5">
          {(protocol.inclusionCriteria || []).map((ic) => (
            <div key={ic.id} className="p-3.5 bg-emerald-50/40 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-900/40 rounded-lg text-xs">
              <span className="font-mono font-bold text-emerald-700 dark:text-emerald-300 mr-2">{ic.id}</span>
              <span className="text-foreground">{ic.text}</span>
            </div>
          ))}
        </div>
      </div>

      <div>
        <h3 className="text-xs font-semibold text-rose-600 dark:text-rose-400 uppercase tracking-wider mb-2">
          Exclusion Criteria ({(protocol.exclusionCriteria || []).length})
        </h3>
        <div className="space-y-1.5">
          {(protocol.exclusionCriteria || []).map((ec) => (
            <div key={ec.id} className="p-3.5 bg-rose-50/40 dark:bg-rose-950/20 border border-rose-200/70 dark:border-rose-900/40 rounded-lg text-xs">
              <span className="font-mono font-bold text-rose-700 dark:text-rose-300 mr-2">{ec.id}</span>
              <span className="text-foreground">{ec.text}</span>
            </div>
          ))}
        </div>
      </div>
    </div>

    {(stage === 3 || (protocol.qaRubric && protocol.qaRubric.length > 0)) && (
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <h3 className="text-xs font-semibold text-blue-600 dark:text-blue-400 uppercase tracking-wider">
            Stage 3 Quality Appraisal Rubric ({qaRules.length} items)
          </h3>
          {protocol.qaThresholds && (
            <span className="text-xs font-mono text-muted-foreground">
              High &ge; {protocol.qaThresholds.highMin} · Moderate &ge; {protocol.qaThresholds.moderateMin}
            </span>
          )}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {qaRules.map((item) => (
            <div key={item.code} className="p-3 bg-muted/40 border border-border rounded-lg text-xs space-y-1">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 rounded font-mono font-semibold text-xs">
                  {item.code}
                </span>
                <span className="font-semibold text-foreground">{item.title}</span>
                {item.fatal && (
                  <span className="px-1.5 py-0.5 bg-rose-100 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 rounded text-xs font-semibold">
                    FATAL GATE
                  </span>
                )}
              </div>
              <p className="text-muted-foreground leading-relaxed">{item.rubric}</p>
            </div>
          ))}
        </div>
      </div>
    )}

    {(stage === 4 || (protocol.codebook?.fields?.length || 0) > 0) && protocol.codebook && (
      <div>
        <h3 className="text-xs font-semibold text-blue-600 dark:text-blue-400 uppercase tracking-wider mb-2">
          Dynamic Codebook Schema v{protocol.codebook.version || '1.0.0'} ({protocol.codebook.fields?.length || 0} fields)
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {(protocol.codebook.fields || []).map((field) => (
            <div key={field.key} className="p-3 bg-muted/40 border border-border rounded-lg text-xs space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-foreground">{field.label}</span>
                <div className="flex items-center gap-1.5">
                  <span className="px-2 py-0.5 bg-secondary text-foreground rounded font-mono text-xs font-medium">
                    {field.type}
                  </span>
                  {field.required !== false && (
                    <span className="px-1.5 py-0.5 bg-amber-100 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 rounded text-xs font-semibold">
                      Required
                    </span>
                  )}
                  {(field.requireQuoteGrounding || field.type === 'quote_anchored_text') && (
                    <span className="px-1.5 py-0.5 bg-blue-100 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 rounded text-xs font-semibold">
                      [Page N] Quote
                    </span>
                  )}
                </div>
              </div>
              <p className="text-muted-foreground">{field.description}</p>
              {field.enumValues && field.enumValues.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {field.enumValues.map((v) => (
                    <span key={v} className="px-1.5 py-0.5 bg-background border border-border rounded text-xs font-mono">
                      {v}
                    </span>
                  ))}
                </div>
              )}
              {field.unit && (
                <p className="text-xs font-mono text-muted-foreground">Unit: {field.unit}</p>
              )}
            </div>
          ))}
        </div>
      </div>
    )}

    {Array.isArray(protocol.consistencyRules) && protocol.consistencyRules.length > 0 && (
      <div>
        <h3 className="text-xs font-semibold text-amber-600 dark:text-amber-400 uppercase tracking-wider mb-2">
          Propositional Consistency Rules ({protocol.consistencyRules.length})
        </h3>
        <div className="space-y-1.5">
          {protocol.consistencyRules.map((rule) => (
            <div key={rule.id} className="p-3.5 bg-muted/40 border border-border rounded-lg text-xs flex flex-wrap items-center justify-between gap-2">
              <span>
                <span className="font-mono font-semibold mr-2">{rule.id}</span>
                {rule.description}
              </span>
              <code className="text-xs font-mono bg-background px-2 py-0.5 rounded border border-border">
                {rule.expression}
              </code>
            </div>
          ))}
        </div>
      </div>
    )}
  </>
);

export const LegacyProtocolDetails = ({ metadata, isPoolB, isPoolC, qaRules }) => {
  const researchObjective = metadata.research_objective || metadata.researchObjective || '';
  const researchQuestions = metadata.research_questions || metadata.researchQuestions || '';
  const researchManifesto = metadata.research_manifesto || metadata.researchManifesto || '';
  const inclusionCriteria = metadata.inclusion_criteria || metadata.inclusionCriteria || '';
  const exclusionCriteria = metadata.exclusion_criteria || metadata.exclusionCriteria || '';
  const ecRules = metadata.ec_rules || metadata.ecRules || [];
  const qaDefinition = metadata.quality_assurance_definition || metadata.qualityAssuranceDefinition || '';
  const extractionRules = metadata.extraction_rules || metadata.extractionRules || [];

  return (
    <>
      {researchObjective && (
        <div>
          <h3 className="text-xs font-semibold text-blue-600 dark:text-blue-400 uppercase tracking-wider mb-1.5">Research Objective</h3>
          <p className="text-[13px] whitespace-pre-wrap leading-relaxed">{researchObjective}</p>
        </div>
      )}
      {typeof researchQuestions === 'string' && researchQuestions && (
        <div>
          <h3 className="text-xs font-semibold text-blue-600 dark:text-blue-400 uppercase tracking-wider mb-1.5">Research Questions</h3>
          <p className="text-[13px] whitespace-pre-wrap leading-relaxed font-mono bg-muted/40 p-3.5 rounded-lg border border-border">{researchQuestions}</p>
        </div>
      )}
      {researchManifesto && (
        <div>
          <h3 className="text-xs font-semibold text-blue-600 dark:text-blue-400 uppercase tracking-wider mb-1.5">Research Manifesto</h3>
          <p className="text-[13px] whitespace-pre-wrap leading-relaxed bg-muted/40 p-3.5 rounded-lg border border-border">{researchManifesto}</p>
        </div>
      )}
      {typeof inclusionCriteria === 'string' && inclusionCriteria && (
        <div>
          <h3 className="text-xs font-semibold text-blue-600 dark:text-blue-400 uppercase tracking-wider mb-1.5">Inclusion Criteria</h3>
          <p className="text-[13px] whitespace-pre-wrap leading-relaxed">{inclusionCriteria}</p>
        </div>
      )}
      {typeof exclusionCriteria === 'string' && exclusionCriteria && (
        <div>
          <h3 className="text-xs font-semibold text-blue-600 dark:text-blue-400 uppercase tracking-wider mb-1.5">Exclusion Criteria</h3>
          <p className="text-[13px] whitespace-pre-wrap leading-relaxed bg-muted/40 p-3.5 rounded-lg border border-border">{exclusionCriteria}</p>
        </div>
      )}
      {ecRules && ecRules.length > 0 && !isPoolC && (
        <div>
          <h3 className="text-xs font-semibold text-blue-600 dark:text-blue-400 uppercase tracking-wider mb-2">EC Rules</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {ecRules.map((rule, idx) => (
              <div key={idx} className="p-3 bg-muted/40 border border-border rounded-lg">
                <span className="inline-block px-2 py-0.5 bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300 text-xs font-semibold rounded mb-1.5">
                  {rule.code}
                </span>
                <p className="text-xs text-muted-foreground leading-relaxed">{rule.description}</p>
              </div>
            ))}
          </div>
        </div>
      )}
      {(isPoolB || isPoolC) && qaDefinition && (
        <div>
          <h3 className="text-xs font-semibold text-blue-600 dark:text-blue-400 uppercase tracking-wider mb-1.5">Quality Assurance Definition</h3>
          <p className="text-[13px] whitespace-pre-wrap leading-relaxed bg-muted/40 p-3.5 rounded-lg border border-border">{qaDefinition}</p>
        </div>
      )}
      {isPoolC && qaRules.length > 0 && (
        <div>
          <h3 className="text-xs font-semibold text-blue-600 dark:text-blue-400 uppercase tracking-wider mb-2">QA Scoring Rules</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {qaRules.map((rule, idx) => (
              <div key={idx} className="p-3 bg-muted/40 border border-border rounded-lg">
                <span className="inline-block px-2 py-0.5 bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300 text-xs font-semibold rounded mb-1.5">
                  {rule.code}
                </span>
                <p className="text-xs leading-relaxed font-semibold">{rule.question}</p>
              </div>
            ))}
          </div>
        </div>
      )}
      {isPoolC && extractionRules.length > 0 && (
        <div>
          <h3 className="text-xs font-semibold text-blue-600 dark:text-blue-400 uppercase tracking-wider mb-2">Data Extraction Schema</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {extractionRules.map((rule, idx) => (
              <div key={idx} className="p-3 bg-muted/40 border border-border rounded-lg">
                <span className="inline-block px-2 py-0.5 bg-secondary text-foreground text-xs font-mono rounded mb-1.5">
                  {rule.json_key || rule.key}
                </span>
                <p className="text-xs leading-relaxed font-semibold">{rule.question}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
};
