import React from 'react';
import { ShieldCheck, FileCheck2 } from 'lucide-react';

export function ImportBundlePreviewCard({ v2Meta, stageMeta, paperCount }) {
  if (!v2Meta) return null;
  return (
    <div className="p-5 rounded-xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/40 dark:bg-emerald-950/20 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FileCheck2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          <span className="text-xs font-extrabold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
            {stageMeta.label}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {v2Meta.hasEmbeddedPdfs && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-600 text-white text-[10px] font-bold">
              Internal · {v2Meta.embeddedPdfCount || 0} Embedded PDFs
            </span>
          )}
          {v2Meta.sha256Verified && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold">
              <ShieldCheck className="w-3 h-3" />
              SHA-256 Verified
            </span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
        <div className="p-4 rounded-lg bg-background/80 border border-border">
          <span className="block text-[10px] text-muted-foreground uppercase font-bold">Domain Context</span>
          <span className="font-bold text-foreground">{v2Meta.protocol.domainContext}</span>
        </div>
        <div className="p-4 rounded-lg bg-background/80 border border-border">
          <span className="block text-[10px] text-muted-foreground uppercase font-bold">Protocol Version</span>
          <span className="font-mono font-bold text-foreground">v{v2Meta.protocol.version}</span>
        </div>
        <div className="p-4 rounded-lg bg-background/80 border border-border">
          <span className="block text-[10px] text-muted-foreground uppercase font-bold">Reviewer Slot</span>
          <span className="font-mono font-bold text-foreground">{v2Meta.reviewerSlotId}</span>
        </div>
        <div className="p-4 rounded-lg bg-background/80 border border-border">
          <span className="block text-[10px] text-muted-foreground uppercase font-bold">Records</span>
          <span className="font-bold text-foreground">{paperCount} papers</span>
        </div>
        <div className="p-4 rounded-lg bg-background/80 border border-border">
          <span className="block text-[10px] text-muted-foreground uppercase font-bold">Codebook Fields</span>
          <span className="font-bold text-foreground">{v2Meta.codebook_fields?.length || 0} fields</span>
        </div>
        <div className="p-4 rounded-lg bg-background/80 border border-border">
          <span className="block text-[10px] text-muted-foreground uppercase font-bold">Saved Decisions</span>
          <span className="font-bold text-foreground">{v2Meta.originalBundle?.decisions?.length || 0}</span>
        </div>
      </div>
    </div>
  );
}
