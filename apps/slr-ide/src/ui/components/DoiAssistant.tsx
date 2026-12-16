'use client';

import React, { useState, useEffect } from 'react';
import {
  Check,
  Copy,
  Edit3,
  ExternalLink,
  Globe,
  Search,
  X,
} from 'lucide-react';
import { Button } from '@/ui/components/Button';
import { toast } from '@/ui/components/Sonner';
import { normalizeDoi } from '@/domain/identification/normalizer';
import { getDoiUrl } from '@/ui/components/SourceLinks';
import { DoiEditForm } from './DoiEditForm';
import { DoiConflictAlert } from './DoiConflictAlert';

export interface DoiAssistantProps {
  readonly projectId: string | null;
  readonly recordId: string;
  readonly title: string;
  readonly doi?: string | null;
  readonly onDoiUpdated?: (newDoi: string | null) => void;
  readonly onSaveAndCheckUnpaywall?: (newDoi: string) => Promise<void>;
  readonly endpoint?: 'fulltexts' | 'records';
  readonly className?: string;
}

export function DoiAssistant({
  projectId,
  recordId,
  title,
  doi,
  onDoiUpdated,
  onSaveAndCheckUnpaywall,
  endpoint = 'fulltexts',
  className = '',
}: DoiAssistantProps): React.ReactElement {
  const [isEditing, setIsEditing] = useState(false);
  const [doiInput, setDoiInput] = useState(doi ?? '');
  const [busy, setBusy] = useState(false);
  const [conflictMessage, setConflictMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setDoiInput(doi ?? '');
    setConflictMessage(null);
    setIsEditing(false);
  }, [doi, recordId]);

  const handleCopyTitle = async (): Promise<void> => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(title);
      } else {
        const ta = document.createElement('textarea');
        ta.value = title;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopied(true);
      toast.success('Title copied to clipboard');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Failed to copy title');
    }
  };

  const scholarSearchUrl = `https://scholar.google.com/scholar?q=${encodeURIComponent(title)}`;
  const crossrefSearchUrl = `https://search.crossref.org/?q=${encodeURIComponent(title)}`;

  const cleanDoi = doi ? normalizeDoi(doi) : null;
  const publisherUrl = cleanDoi ? getDoiUrl(cleanDoi) : null;

  const handleSave = async (checkUnpaywall = false): Promise<boolean> => {
    if (!projectId) return false;
    setBusy(true);
    setConflictMessage(null);

    const apiPath =
      endpoint === 'records'
        ? `/api/projects/${projectId}/records`
        : `/api/projects/${projectId}/fulltexts`;

    const bodyAction =
      endpoint === 'records' ? 'update_doi' : 'update_record_doi';

    try {
      const res = await fetch(apiPath, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: bodyAction,
          recordId,
          doi: doiInput,
        }),
      });

      const data = (await res.json().catch(() => null)) as {
        error?: string;
        conflictRecord?: { id: string; title: string; source: string };
        record?: { doi: string | null };
      } | null;

      if (res.status === 409) {
        const msg =
          data?.error ??
          'This DOI belongs to an existing record. This is probably a duplicate; review it in Duplicates.';
        setConflictMessage(msg);
        toast.error('Duplicate DOI conflict detected');
        return false;
      }

      if (!res.ok) {
        toast.error(data?.error ?? 'Failed to update DOI');
        return false;
      }

      const updatedDoi = data?.record?.doi ?? (doiInput.trim() || null);
      toast.success(updatedDoi ? 'DOI saved' : 'DOI cleared');
      setIsEditing(false);
      onDoiUpdated?.(updatedDoi);

      if (checkUnpaywall && updatedDoi && onSaveAndCheckUnpaywall) {
        await onSaveAndCheckUnpaywall(updatedDoi);
      }
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error updating DOI');
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={`rounded border border-default bg-subtle p-3 space-y-2.5 text-xs ${className}`}
      data-testid="doi-assistant"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 flex-wrap">
          <Globe className="h-3.5 w-3.5 text-accent shrink-0" />
          <strong className="text-primary">DOI:</strong>
          {doi ? (
            <span
              className="font-mono text-secondary font-medium select-all"
              data-testid="current-doi-display"
            >
              {doi}
            </span>
          ) : (
            <span className="px-1.5 py-0.5 rounded text-xs font-semibold bg-status-review-bg text-status-review-fg border border-status-review-border">
              Empty DOI
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {publisherUrl && !isEditing && (
            <Button
              asChild
              size="sm"
              variant="outline"
              className="h-6 text-xs px-2 gap-1"
            >
              <a
                href={publisherUrl}
                target="_blank"
                rel="noopener noreferrer"
                title="Open publisher page in new tab"
                data-testid="publisher-doi-link"
              >
                <span>Publisher page</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            </Button>
          )}

          {!isEditing ? (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setDoiInput(doi ?? '');
                setIsEditing(true);
              }}
              className="h-6 text-xs px-2 gap-1"
              data-testid="edit-doi-btn"
            >
              <Edit3 className="h-3 w-3" />
              <span>{doi ? 'Edit' : 'Add DOI'}</span>
            </Button>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setIsEditing(false);
                setDoiInput(doi ?? '');
                setConflictMessage(null);
              }}
              className="h-6 text-xs px-1.5"
              title="Cancel"
            >
              <X className="h-3 w-3" />
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-default/40">
        <span className="text-muted text-xs">Find DOI:</span>
        <Button
          asChild
          size="sm"
          variant="outline"
          className="h-6 text-xs px-2 gap-1 bg-surface"
        >
          <a
            href={scholarSearchUrl}
            target="_blank"
            rel="noopener noreferrer"
            title="Search Google Scholar by title"
            data-testid="search-scholar-btn"
          >
            <Search className="h-3 w-3 text-secondary" />
            <span>Google Scholar</span>
          </a>
        </Button>

        <Button
          asChild
          size="sm"
          variant="outline"
          className="h-6 text-xs px-2 gap-1 bg-surface"
        >
          <a
            href={crossrefSearchUrl}
            target="_blank"
            rel="noopener noreferrer"
            title="Search Crossref by title"
            data-testid="search-crossref-btn"
          >
            <Search className="h-3 w-3 text-secondary" />
            <span>Crossref</span>
          </a>
        </Button>

        <Button
          size="sm"
          variant="outline"
          onClick={() => void handleCopyTitle()}
          className="h-6 text-xs px-2 gap-1 bg-surface"
          title="Copy article title to clipboard"
          data-testid="copy-title-btn"
        >
          {copied ? (
            <Check className="h-3 w-3 text-status-include-fg" />
          ) : (
            <Copy className="h-3 w-3 text-secondary" />
          )}
          <span>{copied ? 'Copied' : 'Copy Title'}</span>
        </Button>
      </div>

      {isEditing && (
        <DoiEditForm
          doiInput={doiInput}
          setDoiInput={setDoiInput}
          busy={busy}
          onSave={handleSave}
          onCancel={() => {
            setIsEditing(false);
            setConflictMessage(null);
          }}
          showSaveAndCheckUnpaywall={Boolean(onSaveAndCheckUnpaywall)}
        />
      )}

      {conflictMessage && (
        <DoiConflictAlert conflictMessage={conflictMessage} />
      )}
    </div>
  );
}
