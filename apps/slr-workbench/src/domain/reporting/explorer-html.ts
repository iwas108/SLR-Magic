import { assertReplicationBundleChunkSecurity } from './bundle-security';

const SCRIPT_ESCAPE_RE = /[<>&\u2028\u2029]/g;
const SCRIPT_ESCAPE_MAP: Readonly<Record<string, string>> = {
  '<': '\\u003c',
  '>': '\\u003e',
  '&': '\\u0026',
  '\u2028': '\\u2028',
  '\u2029': '\\u2029',
};

const TITLE_ESCAPE_RE = /[&<>"']/g;
const TITLE_ESCAPE_MAP: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeJsonForScriptTag(json: string): string {
  return json.replace(SCRIPT_ESCAPE_RE, (ch) => SCRIPT_ESCAPE_MAP[ch]!);
}

export function escapeHtmlText(text: string): string {
  return text.replace(TITLE_ESCAPE_RE, (ch) => TITLE_ESCAPE_MAP[ch]!);
}

export function escapeInlineJs(js: string): string {
  return js.replace(/<\/script/gi, '<\\/script');
}

export function assembleExplorerHtml(params: {
  readonly title: string;
  readonly shellHtml: string;
  readonly inlineCss: string;
  readonly inlineJs: string;
  readonly payloadJson: string;
}): string {
  const safeTitle = escapeHtmlText(params.title);
  const safeJson = escapeJsonForScriptTag(params.payloadJson);
  const safeJs = escapeInlineJs(params.inlineJs);
  return params.shellHtml
    .replace('__EXPLORER_TITLE__', () => safeTitle)
    .replace('/*__EXPLORER_CSS__*/', () => params.inlineCss)
    .replace('__EXPLORER_DATA_JSON__', () => safeJson)
    .replace('/*__EXPLORER_JS__*/', () => safeJs);
}

const FORBIDDEN_HTML_PATTERNS: ReadonlyArray<{ readonly label: string; readonly regex: RegExp }> = [
  { label: 'pdf_stored_path', regex: /"pdf_stored_path"\s*:/i },
  { label: 'abstract field', regex: /"abstract"\s*:/i },
  { label: 'costUsd field', regex: /"costUsd"\s*:/i },
  { label: 'totalCost field', regex: /"totalCost"\s*:/i },
  { label: 'external script/link tag', regex: /<(?:script|link)\b[^>]+(?:src|href)\s*=\s*["']https?:\/\//i },
];

const COMBINED_FORBIDDEN_HTML_REGEX =
  /"(?:pdf_stored_path|abstract|costUsd|totalCost)"\s*:|<(?:script|link)\b[^>]+(?:src|href)\s*=\s*["']https?:\/\//i;

export function assertExplorerJsonSecurity(
  json: string,
  opts?: { readonly researcherEmail?: string | null; readonly osUsername?: string | null }
): void {
  if (COMBINED_FORBIDDEN_HTML_REGEX.test(json)) {
    const rule = FORBIDDEN_HTML_PATTERNS.find((r) => r.regex.test(json))!;
    throw new Error(`Security violation: forbidden ${rule.label} detected in Workbench Archive JSON.`);
  }
  assertReplicationBundleChunkSecurity(
    'workbench_archive.json',
    json,
    opts?.researcherEmail,
    opts?.osUsername
  );
}

export function assertExplorerHtmlSecurity(
  html: string,
  opts?: {
    readonly researcherEmail?: string | null;
    readonly osUsername?: string | null;
    readonly payloadAlreadyVerified?: boolean;
  }
): void {
  if (!html.includes("default-src 'none'")) {
    throw new Error('Security violation: Review Explorer HTML is missing strict CSP default-src none.');
  }
  const scanTarget = opts?.payloadAlreadyVerified
    ? html.replace(
        /<script\s+id="slr-workbench-(?:archive|data)"\s+type="application\/(?:octet-stream|gzip\+base64)">[\s\S]*?<\/script>/i,
        ''
      )
    : html;
  if (COMBINED_FORBIDDEN_HTML_REGEX.test(scanTarget)) {
    const rule = FORBIDDEN_HTML_PATTERNS.find((r) => r.regex.test(scanTarget))!;
    throw new Error(`Security violation: forbidden ${rule.label} detected in Review Explorer HTML.`);
  }
  assertReplicationBundleChunkSecurity(
    'review_explorer.html',
    scanTarget,
    opts?.researcherEmail,
    opts?.osUsername
  );
}
