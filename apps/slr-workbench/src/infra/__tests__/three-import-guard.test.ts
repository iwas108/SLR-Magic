import fs from 'node:fs';
import path from 'node:path';
import { getIdeRoot } from '../paths/workspace-paths';
import { describe, expect, it } from 'vitest';

function collectSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'node_modules') continue;
      out.push(...collectSourceFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

describe('M5.52b three.js bundle isolation guard', () => {
  it('allows three.js imports only inside ui/screens/visual/three/ and requires dynamic import for ThreeSceneRenderer', () => {
    const srcRoot = path.resolve(getIdeRoot(), 'src');
    const files = collectSourceFiles(srcRoot);
    const threeImportRe = /(?:import|export)\s+[^'"]*from\s+['"]three(?:\/[^'"]*)?['"]/;
    const rendererImportRe = /ThreeSceneRenderer/;

    const threeViolations: string[] = [];
    const reactInThreeViolations: string[] = [];
    const rendererViolations: string[] = [];

    for (const file of files) {
      const rel = path.relative(srcRoot, file).replace(/\\/g, '/');
      const text = fs.readFileSync(file, 'utf8');

      if (threeImportRe.test(text) && !rel.startsWith('ui/screens/visual/three/')) {
        threeViolations.push(rel);
      }
      if (rel.startsWith('ui/screens/visual/three/') && /from\s+['"]react['"]/.test(text)) {
        reactInThreeViolations.push(rel);
      }
      if (rendererImportRe.test(text) && rel !== 'ui/screens/visual/ThreeSceneRenderer.tsx') {
        if (rel !== 'ui/screens/TwinAnatomyScreen.tsx' && rel !== 'ui/screens/visual/AnatomyDiffView.tsx') {
          rendererViolations.push(`${rel} (unexpected reference)`);
        } else if (
          /^\s*import\s+.*ThreeSceneRenderer/m.test(text) ||
          (!text.includes("import('./visual/ThreeSceneRenderer')") && !text.includes("import('./ThreeSceneRenderer')"))
        ) {
          rendererViolations.push(`${rel} (must use next/dynamic ssr:false)`);
        }
      }
    }

    expect(threeViolations).toEqual([]);
    expect(reactInThreeViolations).toEqual([]);
    expect(rendererViolations).toEqual([]);
  });
});
