const ALLOWED_GENERATED_PDF_PATHS = new Set(['prisma_2020_flow.pdf']);

const GENERIC_SYSTEM_USERNAMES = new Set([
  'root',
  'user',
  'admin',
  'administrator',
  'runner',
  'ubuntu',
  'node',
  'nobody',
  'system',
  'guest',
  'default',
  'container',
  'codespace',
  'vscode',
]);

const WINDOWS_DRIVE_PATH_REGEX = /(?<=^|[\s"'`(=,;[{])[A-Za-z]:(?:\\{1,2}|\/)[^\s"'`,;\]})<>|]{2,}/;
const WINDOWS_UNC_PATH_REGEX = /(?<=^|[\s"'`(=,;[{])\\\\[A-Za-z0-9_.-]+\\[A-Za-z0-9_.$ -]+/;
const FILE_URI_REGEX = /\bfile:\/\/\//i;
const UNIX_ROOT_PATH_REGEX =
  /(?:^|[\s"'`(=,;[{])(\/(?:Users|home|root|var|tmp|private|etc|opt|mnt|Volumes|srv|usr|Library)\/[^\s"'`,;\]})<>]+)/;

const GLOBAL_LOCAL_PATH_REGEX =
  /file:\/\/\/[^\s"'`,;\]})<>|]+|(?<![A-Za-z0-9_])[A-Za-z]:(?:\\{1,2}|\/)[^\s"'`,;\]})<>|]{2,}|\\\\[A-Za-z0-9_.-]+\\[^\s"'`,;\]})<>|]+|\/(?:Users|home|root|var|tmp|private|etc|opt|mnt|Volumes|srv|usr|Library)\/[^\s"'`,;\]})<>]+/gi;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function stripPathToBasename(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const parts = trimmed.split(/[\\/]+/).filter((p) => p.length > 0);
  return parts[parts.length - 1] ?? '';
}

export function stripLocalPathsFromText(text: string): string {
  if (!text.includes('/') && !text.includes('\\')) return text;
  return text.replace(GLOBAL_LOCAL_PATH_REGEX, (match) => stripPathToBasename(match));
}

export function isAbsoluteLocalPath(value: string): boolean {
  const trimmed = value.trim();
  return (
    /^[A-Za-z]:(?:\\{1,2}|\/)/.test(trimmed) ||
    /^\\\\[A-Za-z0-9_.-]+\\/.test(trimmed) ||
    /^file:\/\/\//i.test(trimmed) ||
    /^\/(?:Users|home|root|var|tmp|private|etc|opt|mnt|Volumes|srv|usr|Library)\//.test(trimmed)
  );
}

export function sanitizeLocalPathsDeep(value: unknown): unknown {
  if (typeof value === 'string') {
    return stripLocalPathsFromText(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeLocalPathsDeep(item));
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    const out: Record<string, unknown> = {};
    const hasBackupFileName = entries.some(([k, v]) => k === 'backupFileName' && typeof v === 'string' && v.trim().length > 0);

    for (const [key, rawVal] of entries) {
      if (key.toLowerCase() === 'backuppath') {
        if (!hasBackupFileName && typeof rawVal === 'string' && rawVal.trim().length > 0) {
          out.backupFileName = stripPathToBasename(rawVal);
        }
        continue;
      }
      if (typeof rawVal === 'string' && /(?:Path|Dir|Directory)$/.test(key) && isAbsoluteLocalPath(rawVal)) {
        out[key] = stripPathToBasename(rawVal);
        continue;
      }
      out[key] = sanitizeLocalPathsDeep(rawVal);
    }
    return out;
  }
  return value;
}

export function createBundleChunkSecurityChecker(
  researcherEmail?: string | null,
  osUsername?: string | null
): (filePath: string, chunkText: string) => void {
  const trimmedEmail = researcherEmail?.trim() ?? '';
  const emailRegex = trimmedEmail.length > 3 ? new RegExp(escapeRegExp(trimmedEmail), 'i') : null;
  const trimmedUser = osUsername?.trim() ?? '';
  let userRegex: RegExp | null = null;
  let encodedRegex: RegExp | null = null;
  if (trimmedUser.length >= 3 && !GENERIC_SYSTEM_USERNAMES.has(trimmedUser.toLowerCase())) {
    userRegex = new RegExp(`(?<![A-Za-z0-9_])${escapeRegExp(trimmedUser)}(?![A-Za-z0-9_])`, 'i');
    if (trimmedUser.includes(' ')) {
      const encodedUser = trimmedUser.replace(/\s+/g, '%20');
      encodedRegex = new RegExp(`(?<![A-Za-z0-9_])${escapeRegExp(encodedUser)}(?![A-Za-z0-9_])`, 'i');
    }
  }

  return (filePath: string, chunkText: string): void => {
    const lowerPath = filePath.toLowerCase();
    const isAllowedGeneratedPdf = ALLOWED_GENERATED_PDF_PATHS.has(lowerPath);
    if (!isAllowedGeneratedPdf && lowerPath.endsWith('.pdf')) {
      throw new Error(`Security violation: replication bundle must never contain PDF files (${filePath})`);
    }
    if (!isAllowedGeneratedPdf && chunkText.includes('%PDF-')) {
      throw new Error(`Security violation: binary PDF content detected in ${filePath}`);
    }
    if (/(AIzaSy[A-Za-z0-9_-]{33}|sk-[A-Za-z0-9]{20,}|bearer\s+[a-zA-Z0-9_.-]{20,})/i.test(chunkText)) {
      throw new Error(`Security violation: potential API key or secret detected in ${filePath}`);
    }
    if (emailRegex !== null && emailRegex.test(chunkText)) {
      throw new Error(`Security violation: researcher email detected in replication bundle file ${filePath}`);
    }
    if (
      WINDOWS_DRIVE_PATH_REGEX.test(chunkText) ||
      WINDOWS_UNC_PATH_REGEX.test(chunkText) ||
      FILE_URI_REGEX.test(chunkText)
    ) {
      throw new Error(`Security violation: local Windows path detected in replication bundle file ${filePath}`);
    }
    if (UNIX_ROOT_PATH_REGEX.test(chunkText)) {
      throw new Error(`Security violation: local Unix path detected in replication bundle file ${filePath}`);
    }
    if (
      userRegex !== null &&
      (userRegex.test(chunkText) || (encodedRegex !== null && encodedRegex.test(chunkText)))
    ) {
      throw new Error(`Security violation: OS username detected in replication bundle file ${filePath}`);
    }
  };
}

export function assertReplicationBundleChunkSecurity(
  filePath: string,
  chunkText: string,
  researcherEmail?: string | null,
  osUsername?: string | null
): void {
  createBundleChunkSecurityChecker(researcherEmail, osUsername)(filePath, chunkText);
}
