'use client';

import React, { useMemo, useState } from 'react';
import JsonView from '@uiw/react-json-view';
import { Check, Copy, Download, Search } from 'lucide-react';
import { Button } from '@/ui/components/Button';

interface RunCallJsonViewerProps {
  readonly rawResponseText: string;
  readonly isValidJson: boolean;
  readonly runId: string;
  readonly recordId: string;
  readonly callId: string;
}

function filterJsonByQuery(node: unknown, queryLower: string, keyPath = ''): { matched: boolean; value: unknown } {
  if (node === null || node === undefined) {
    const matched = keyPath.toLowerCase().includes(queryLower) || String(node).toLowerCase().includes(queryLower);
    return { matched, value: node };
  }
  if (typeof node !== 'object') {
    const strVal = String(node).toLowerCase();
    const matched = keyPath.toLowerCase().includes(queryLower) || strVal.includes(queryLower);
    return { matched, value: node };
  }
  if (Array.isArray(node)) {
    const filteredItems: unknown[] = [];
    for (let i = 0; i < node.length; i++) {
      const child = filterJsonByQuery(node[i], queryLower, `${keyPath}[${i}]`);
      if (child.matched) filteredItems.push(child.value);
    }
    const selfMatched = keyPath.toLowerCase().includes(queryLower);
    if (selfMatched) return { matched: true, value: node };
    return { matched: filteredItems.length > 0, value: filteredItems };
  }
  const resultObj: Record<string, unknown> = {};
  let anyChildMatched = false;
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    const nextPath = keyPath ? `${keyPath}.${k}` : k;
    if (k.toLowerCase().includes(queryLower)) {
      resultObj[k] = v;
      anyChildMatched = true;
    } else {
      const child = filterJsonByQuery(v, queryLower, nextPath);
      if (child.matched) {
        resultObj[k] = child.value;
        anyChildMatched = true;
      }
    }
  }
  return { matched: anyChildMatched, value: resultObj };
}

export function RunCallJsonViewer({
  rawResponseText,
  isValidJson,
  runId,
  recordId,
  callId,
}: RunCallJsonViewerProps): React.JSX.Element {
  const [collapsedState, setCollapsedState] = useState<boolean | number>(2);
  const [treeVersion, setTreeVersion] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [copied, setCopied] = useState(false);

  const parsedJson = useMemo<object | null>(() => {
    if (!isValidJson || !rawResponseText.trim()) return null;
    try {
      const parsed: unknown = JSON.parse(rawResponseText);
      if (parsed && typeof parsed === 'object') return parsed as object;
      return { value: parsed };
    } catch {
      return null;
    }
  }, [rawResponseText, isValidJson]);

  const displayedJson = useMemo<object | null>(() => {
    if (!parsedJson) return null;
    const trimmed = searchQuery.trim().toLowerCase();
    if (!trimmed) return parsedJson;
    const filtered = filterJsonByQuery(parsedJson, trimmed);
    if (filtered.matched && filtered.value && typeof filtered.value === 'object') {
      return filtered.value as object;
    }
    return {};
  }, [parsedJson, searchQuery]);

  const handleSetCollapsed = (val: boolean | number) => {
    setCollapsedState(val);
    setTreeVersion((v) => v + 1);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(rawResponseText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard fallback
    }
  };

  const handleDownload = () => {
    const blob = new Blob([rawResponseText], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `run-${runId.slice(0, 8)}-record-${recordId}-call-${callId.slice(0, 8)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const byteSize = useMemo(() => new TextEncoder().encode(rawResponseText).length, [rawResponseText]);

  const jsonThemeStyle = {
    '--w-rjv-font-family': 'var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace)',
    '--w-rjv-background-color': 'var(--bg-surface)',
    '--w-rjv-color': 'var(--text-primary)',
    '--w-rjv-key-string': 'var(--accent-primary)',
    '--w-rjv-type-string-color': 'var(--status-success)',
    '--w-rjv-type-int-color': 'var(--status-info)',
    '--w-rjv-type-float-color': 'var(--status-info)',
    '--w-rjv-type-boolean-color': 'var(--status-warning)',
    '--w-rjv-type-null-color': 'var(--text-muted)',
    '--w-rjv-colon-color': 'var(--text-secondary)',
    '--w-rjv-brackets-color': 'var(--text-secondary)',
    '--w-rjv-arrow-color': 'var(--text-secondary)',
    '--w-rjv- quotes-color': 'var(--text-muted)',
    fontSize: '12px',
    lineHeight: '1.55',
    padding: '12px',
  } as React.CSSProperties;

  return (
    <div className="space-y-3" data-testid="call-detail-json-tab">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--border-default)] bg-[var(--bg-elevated)] p-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            size="sm"
            variant={collapsedState === false ? 'default' : 'secondary'}
            onClick={() => handleSetCollapsed(false)}
            data-testid="json-expand-all-btn"
          >
            Expand all
          </Button>
          <Button
            size="sm"
            variant={collapsedState === true ? 'default' : 'secondary'}
            onClick={() => handleSetCollapsed(true)}
            data-testid="json-collapse-all-btn"
          >
            Collapse all
          </Button>
          <span className="mx-1 text-[11px] text-[var(--text-muted)]">Depth:</span>
          {[1, 2, 3].map((depth) => (
            <Button
              key={depth}
              size="sm"
              variant={collapsedState === depth ? 'default' : 'ghost'}
              onClick={() => handleSetCollapsed(depth)}
              data-testid={`json-depth-${depth}-btn`}
            >
              {depth}
            </Button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search keys or values..."
              data-testid="json-search-input"
              className="h-7 w-48 rounded border border-[var(--border-default)] bg-[var(--bg-surface)] pl-8 pr-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none"
            />
          </div>
          <Button size="sm" variant="secondary" onClick={() => void handleCopy()} data-testid="json-copy-btn">
            {copied ? <Check className="mr-1 h-3.5 w-3.5" /> : <Copy className="mr-1 h-3.5 w-3.5" />}
            {copied ? 'Copied' : 'Copy JSON'}
          </Button>
          <Button size="sm" variant="secondary" onClick={handleDownload} data-testid="json-download-btn">
            <Download className="mr-1 h-3.5 w-3.5" />
            Download .json
          </Button>
        </div>
      </div>

      <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] font-mono px-1">
        <span>Full untruncated response ({byteSize.toLocaleString('en-US')} bytes)</span>
        <span>{isValidJson ? 'Valid JSON' : 'Plain text / Malformed JSON'}</span>
      </div>

      {!isValidJson || !displayedJson ? (
        <div className="space-y-2" data-testid="json-plain-text-fallback">
          <div className="rounded border border-[var(--status-warning)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--status-warning)]">
            Response text is not valid JSON (for example, an incomplete or malformed output). Showing complete untruncated plain text below.
          </div>
          <pre
            data-identifier="raw-json-response"
            className="overflow-x-auto whitespace-pre-wrap break-words rounded border border-[var(--border-default)] bg-[var(--bg-surface)] p-3 font-mono text-xs text-[var(--text-primary)]"
          >
            {rawResponseText || '(Empty response)'}
          </pre>
        </div>
      ) : (
        <div
          data-identifier="raw-json-response"
          className="overflow-x-auto rounded border border-[var(--border-default)] bg-[var(--bg-surface)]"
          data-testid="json-tree-container"
        >
          <JsonView
            key={`${callId}-${treeVersion}-${searchQuery ? 'search' : 'full'}`}
            value={displayedJson}
            collapsed={searchQuery.trim().length > 0 ? false : collapsedState}
            shortenTextAfterLength={0}
            displayDataTypes={false}
            displayObjectSize={true}
            enableClipboard={true}
            style={jsonThemeStyle}
          />
        </div>
      )}
    </div>
  );
}
