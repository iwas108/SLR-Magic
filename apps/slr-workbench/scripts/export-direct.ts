import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import { createReplicationBundleZipStream } from '../src/application/use-cases/replication-bundle-zip';
import { buildReviewExplorerExport } from '../src/application/use-cases/review-explorer-use-case';
import type { ReportingUseCaseDeps } from '../src/application/use-cases/reporting-use-cases';
import { createReadOnlyExportContainer } from '../src/infra/export-readonly-container';

const FORBIDDEN_WRITE_DIRS = ['pdf_library', 'pdfs', 'backups', 'data'];

export function assertSafeExportOutputPath(outPath: string, cwd: string = process.cwd()): string {
  const resolved = path.resolve(cwd, outPath);
  for (const dir of FORBIDDEN_WRITE_DIRS) {
    const forbiddenRoot = path.resolve(cwd, dir);
    const rel = path.relative(forbiddenRoot, resolved);
    if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) {
      throw new Error(`Refusing to write export inside protected directory "${dir}": ${resolved}`);
    }
  }
  return resolved;
}

export interface DirectExportCliArgs {
  readonly mode: 'bundle' | 'explorer';
  readonly dbPath?: string;
  readonly projectId?: string;
  readonly protocolVersionId?: string;
  readonly outPath?: string;
  readonly variant: 'light' | 'full';
  readonly includeHumanNotes: boolean;
}

export function parseDirectExportArgs(argv: readonly string[]): DirectExportCliArgs {
  const [rawMode, ...rest] = argv;
  if (rawMode !== 'bundle' && rawMode !== 'explorer') {
    throw new Error('Usage: tsx scripts/export-direct.ts <bundle|explorer> [--db <path>] [--project <id>] [--protocol <id>] [--out <path>] [--variant light|full] [--no-human-notes]');
  }
  let dbPath: string | undefined;
  let projectId: string | undefined;
  let protocolVersionId: string | undefined;
  let outPath: string | undefined;
  let variant: 'light' | 'full' = 'full';
  let includeHumanNotes = true;

  let i = 0;
  const takeNext = (flag: string): string => {
    const val = rest[++i];
    if (!val || val.startsWith('--')) {
      throw new Error(`Missing value for ${flag}`);
    }
    return val;
  };

  for (; i < rest.length; i++) {
    const arg = rest[i];
    if (arg === '--db') dbPath = takeNext(arg);
    else if (arg === '--project') projectId = takeNext(arg);
    else if (arg === '--protocol') protocolVersionId = takeNext(arg);
    else if (arg === '--out') outPath = takeNext(arg);
    else if (arg === '--variant') {
      const v = takeNext(arg);
      if (v !== 'light' && v !== 'full') {
        throw new Error(`Invalid --variant value "${v}"; expected "light" or "full".`);
      }
      variant = v;
    } else if (arg === '--no-human-notes') {
      includeHumanNotes = false;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return { mode: rawMode, dbPath, projectId, protocolVersionId, outPath, variant, includeHumanNotes };
}

export async function runDirectExport(args: DirectExportCliArgs, cwd: string = process.cwd()): Promise<{ readonly outputPath: string; readonly bytes: number }> {
  if (args.outPath) {
    assertSafeExportOutputPath(args.outPath, cwd);
  }
  const container = createReadOnlyExportContainer(args.dbPath);
  try {
    const projects = container.projects.listAll();
    const project = args.projectId
      ? projects.find((p) => p.id === args.projectId)
      : projects.length === 1
        ? projects[0]
        : undefined;
    if (!project) {
      if (!args.projectId && projects.length > 1) {
        throw new Error(`Multiple projects found (${projects.map((p) => p.id).join(', ')}); pass --project <id>.`);
      }
      throw new Error(`Project not found${args.projectId ? ` (id: ${args.projectId})` : ''}.`);
    }

    const exportsDir = path.resolve(cwd, 'exports');
    if (args.mode === 'bundle') {
      const res = await createReplicationBundleZipStream(
        container as unknown as ReportingUseCaseDeps,
        project.id,
        { protocolVersionId: args.protocolVersionId }
      );
      if (!res.ok) throw new Error(res.error);
      const targetPath = assertSafeExportOutputPath(
        args.outPath ?? path.join(exportsDir, res.value.fileName),
        cwd
      );
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      const nodeStream = Readable.fromWeb(res.value.stream as unknown as NodeReadableStream);
      await pipeline(nodeStream, fs.createWriteStream(targetPath));
      const stat = fs.statSync(targetPath);
      return { outputPath: targetPath, bytes: stat.size };
    }

    const res = await buildReviewExplorerExport(container, project.id, {
      variant: args.variant,
      protocolVersionId: args.protocolVersionId,
      includeHumanNotes: args.includeHumanNotes,
    });
    if (!res.ok) throw new Error(res.error);
    const targetPath = assertSafeExportOutputPath(
      args.outPath ?? path.join(exportsDir, res.value.fileName),
      cwd
    );
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, res.value.html, 'utf8');
    return { outputPath: targetPath, bytes: Buffer.byteLength(res.value.html, 'utf8') };
  } finally {
    container.close();
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]).endsWith(path.join('scripts', 'export-direct.ts'));
if (isMain) {
  const t0 = Date.now();
  const parsed = parseDirectExportArgs(process.argv.slice(2));
  runDirectExport(parsed)
    .then(({ outputPath, bytes }) => {
      const elapsedSec = ((Date.now() - t0) / 1000).toFixed(2);
      console.log(`Exported ${parsed.mode} to ${outputPath} (${bytes} bytes) in ${elapsedSec}s`);
    })
    .catch((err) => {
      console.error(err instanceof Error ? err.message : String(err));
      process.exit(1);
    });
}
