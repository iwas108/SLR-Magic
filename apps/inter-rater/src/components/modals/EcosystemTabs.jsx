import React from 'react';
import {
  ExternalLink,
  Copy,
  Check,
  Laptop,
  ShieldCheck,
  BarChart3,
  Database,
  Cpu,
  ArrowRight,
  Layers,
  Lock,
  Info,
} from 'lucide-react';
import {
  ECOSYSTEM_MODULES,
  ECOSYSTEM_WORKFLOW_STEPS,
  ECOSYSTEM_FILE_SPECS,
  resolveModuleUrl,
} from '../../lib/services/ecosystem-data';

const ICON_MAP = {
  Laptop,
  ShieldCheck,
  BarChart3,
  Database,
  Cpu,
};

export function EcosystemModulesTab({ currentModuleId, copiedPort, onCopyUrl }) {
  return (
    <div className="space-y-4">
      <div className="p-3.5 rounded-lg border border-border bg-blue-50/50 dark:bg-blue-950/20 flex items-start gap-3">
        <div className="w-7 h-7 rounded-md bg-blue-500/15 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0 mt-0.5">
          <Info className="w-4 h-4" />
        </div>
        <div className="text-xs space-y-1">
          <p className="font-semibold text-foreground">
            Local-First, File-Synchronized Architectural Paradigm
          </p>
          <p className="text-muted-foreground leading-relaxed">
            SLR Magic is built around independent, single-responsibility sub-modules to preserve strict data privacy,
            enable offline execution, and prevent cognitive anchoring during blinded human reviews. Data flows cleanly between
            modules using standardized <code className="px-1 py-0.5 rounded bg-muted font-mono text-xs">.slr</code>,{' '}
            <code className="px-1 py-0.5 rounded bg-muted font-mono text-xs">.slr-viewer</code>, and{' '}
            <code className="px-1 py-0.5 rounded bg-muted font-mono text-xs">.slr-review</code> file handshakes without external cloud dependencies.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        {ECOSYSTEM_MODULES.map((mod) => {
          const isCurrent = mod.id === currentModuleId;
          const Icon = ICON_MAP[mod.iconName] || Layers;
          const modUrl = resolveModuleUrl(mod.defaultPort, mod.id);
          const isCopied = copiedPort === mod.defaultPort;

          return (
            <div
              key={mod.id}
              className={`relative flex flex-col justify-between p-4 rounded-lg border transition-all duration-200 ${
                isCurrent
                  ? 'border-primary/60 bg-primary/5 ring-1 ring-primary/30'
                  : 'border-border bg-card hover:bg-muted/30'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2.5 mb-2.5">
                  <div className="flex items-center gap-2.5">
                    <div
                      className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border ${
                        isCurrent
                          ? 'bg-primary text-primary-foreground border-primary/40'
                          : 'bg-secondary text-foreground border-border'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="flex items-center gap-1.5">
                        <h3 className="text-[13px] font-semibold text-foreground">{mod.name}</h3>
                        {isCurrent && (
                          <span className="px-1.5 py-0.5 rounded text-xs font-semibold bg-primary text-primary-foreground">
                            ACTIVE
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-medium text-primary line-clamp-1">{mod.role}</p>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded text-xs font-mono font-semibold uppercase tracking-wider bg-secondary border border-border text-muted-foreground shrink-0">
                    {mod.badgeText}
                  </span>
                </div>

                <p className="text-xs text-muted-foreground mb-3 leading-relaxed">{mod.description}</p>

                <div className="flex flex-wrap gap-1 mb-3">
                  {mod.techStack.map((tech) => (
                    <span
                      key={tech}
                      className="px-1.5 py-0.5 rounded text-xs font-mono bg-muted/60 border border-border/60 text-foreground/80"
                    >
                      {tech}
                    </span>
                  ))}
                </div>

                <div className="space-y-1.5 mb-3">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Key Capabilities
                  </p>
                  <ul className="space-y-1">
                    {mod.capabilities.slice(0, 3).map((cap, i) => (
                      <li key={i} className="text-xs flex items-start gap-2 text-foreground/90">
                        <span className="w-1.5 h-1.5 rounded-full bg-primary shrink-0 mt-1.5" />
                        <div>
                          <span className="font-semibold">{cap.title}:</span>{' '}
                          <span className="text-muted-foreground">{cap.desc}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="pt-2.5 border-t border-border/60 flex items-center justify-between gap-2 text-xs mt-1">
                {mod.defaultPort ? (
                  <div className="flex items-center gap-1.5 truncate">
                    <span className="font-mono text-xs text-muted-foreground bg-muted px-1.5 py-0.5 rounded border border-border/60">
                      :{mod.defaultPort}
                    </span>
                    <span className="font-mono text-xs text-muted-foreground truncate" title={modUrl}>
                      {modUrl}
                    </span>
                  </div>
                ) : (
                  <span className="text-xs text-muted-foreground italic">Cloud / Browser Environment</span>
                )}

                <div className="flex items-center gap-1.5 shrink-0">
                  {mod.defaultPort && (
                    <button
                      type="button"
                      onClick={() => onCopyUrl(modUrl, mod.defaultPort)}
                      className="p-1.5 rounded-md border border-border hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                      title="Copy URL"
                    >
                      {isCopied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  )}

                  {mod.defaultPort && !isCurrent ? (
                    <a
                      href={modUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-primary text-primary-foreground text-xs font-medium hover:opacity-90 transition-all"
                    >
                      <span>Open</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  ) : isCurrent ? (
                    <span className="px-2 py-1 rounded-md bg-muted text-muted-foreground text-xs font-medium border border-border">
                      Current
                    </span>
                  ) : null}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function EcosystemLifecycleTab() {
  return (
    <div className="space-y-4">
      <div className="p-3.5 rounded-lg border border-border bg-muted/20">
        <h3 className="text-[13px] font-semibold mb-1">Standard 5-Step Systematic Review Data Flow</h3>
        <p className="text-xs text-muted-foreground leading-relaxed">
          Research reference packages, blinded human calibration pools, and finalized publication cohorts move across
          modules via verified local file handshakes.
        </p>
      </div>

      <div className="space-y-3">
        {ECOSYSTEM_WORKFLOW_STEPS.map((step) => {
          const fromMod = ECOSYSTEM_MODULES.find((m) => m.id === step.fromModuleId);
          const toMod = ECOSYSTEM_MODULES.find((m) => m.id === step.toModuleId);

          return (
            <div
              key={step.step}
              className="p-4.5 rounded-lg border border-border bg-card flex flex-col md:flex-row items-start md:items-center justify-between gap-3"
            >
              <div className="flex items-start gap-3">
                <div className="w-7 h-7 rounded-full bg-primary text-primary-foreground font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                  {step.step}
                </div>
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="text-[13px] font-semibold text-foreground">{step.name}</h4>
                    <span className="px-2 py-0.5 rounded text-xs font-mono font-semibold bg-muted border border-border text-foreground">
                      {step.fileFormat}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed max-w-2xl">{step.description}</p>
                  <div className="flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400">
                    <Lock className="w-3 h-3 shrink-0" />
                    <span>{step.privacyGuarantee}</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 px-2.5 py-1 rounded-md bg-secondary/80 border border-border text-xs shrink-0 self-stretch md:self-auto justify-center">
                <span className="font-semibold text-foreground">{fromMod?.shortName || 'External DB'}</span>
                <ArrowRight className="w-3.5 h-3.5 text-muted-foreground" />
                <span className="font-semibold text-primary">{toMod?.shortName}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function EcosystemFilesTab() {
  return (
    <div className="space-y-4">
      <div className="p-3.5 rounded-lg border border-border bg-muted/20">
        <h3 className="text-[13px] font-semibold mb-1">Standardized File Handshakes & Offline Interoperability</h3>
        <p className="text-xs text-muted-foreground leading-relaxed">
          SLR Magic uses file-based exchange protocols. No database ports are opened across the network, and no external
          microservices are required.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        {ECOSYSTEM_FILE_SPECS.map((file) => (
          <div key={file.extension} className="p-4 rounded-lg border border-border bg-card space-y-2.5">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-md bg-primary/10 border border-primary/20 text-primary flex items-center justify-center font-mono font-bold text-xs">
                {file.extension}
              </div>
              <div>
                <h4 className="text-[13px] font-semibold">{file.fullName}</h4>
                <span className="text-xs font-mono text-muted-foreground uppercase">{file.extension}</span>
              </div>
            </div>

            <p className="text-xs text-muted-foreground leading-relaxed">{file.purpose}</p>

            <div className="space-y-1 text-xs">
              <div className="flex justify-between py-1 border-t border-border/50">
                <span className="text-muted-foreground">Primary Producer:</span>
                <span className="font-semibold text-foreground">{file.primaryProducer}</span>
              </div>
              <div className="flex justify-between py-1 border-t border-border/50">
                <span className="text-muted-foreground">Primary Consumer:</span>
                <span className="font-semibold text-foreground">{file.primaryConsumer}</span>
              </div>
              <div className="flex justify-between py-1 border-t border-border/50">
                <span className="text-muted-foreground">Internal Structure:</span>
                <span className="font-mono text-xs text-foreground text-right">{file.formatDescription}</span>
              </div>
            </div>

            <div className="p-2 rounded-md bg-muted/40 border border-border/60 text-xs text-muted-foreground flex items-start gap-2">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
              <span>{file.privacyNote}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
