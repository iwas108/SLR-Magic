import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const viewerDistDir = path.join(rootDir, 'apps', 'slr-viewer', 'dist');
const launcherDistDir = path.join(rootDir, 'launcher', 'dist');

if (!fs.existsSync(viewerDistDir)) {
  console.error(`Missing viewer build output at ${viewerDistDir}. Run build:launcher first.`);
  process.exit(1);
}

fs.rmSync(launcherDistDir, { recursive: true, force: true });
fs.mkdirSync(launcherDistDir, { recursive: true });

let totalBytes = 0;
let fileCount = 0;

function copyRecursive(src, dest) {
  const entries = fs.readdirSync(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      fs.mkdirSync(destPath, { recursive: true });
      copyRecursive(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
      totalBytes += fs.statSync(destPath).size;
      fileCount += 1;
    }
  }
}

copyRecursive(viewerDistDir, launcherDistDir);

const mb = (totalBytes / (1024 * 1024)).toFixed(2);
console.log(`Synced launcher/dist (${fileCount} files, ${totalBytes} bytes / ${mb} MB)`);
