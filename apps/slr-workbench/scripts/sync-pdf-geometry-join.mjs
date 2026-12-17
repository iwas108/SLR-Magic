import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const ideDir = path.resolve(import.meta.dirname, '..');
const srcPath = path.resolve(ideDir, 'src/domain/fulltext/pdf-geometry-join.ts');
const destPath = path.resolve(ideDir, 'src/infra/fulltext/pdf-geometry-join.mjs');

export function generatePdfGeometryJoinMjs(tsSource) {
  const transpiled = ts.transpileModule(tsSource, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      removeComments: false,
    },
  });
  return (
    '// AUTO-GENERATED from src/domain/fulltext/pdf-geometry-join.ts — do not edit directly.\n' +
    transpiled.outputText.replace(/\r\n/g, '\n')
  );
}

if (process.argv.some((a) => a.endsWith('sync-pdf-geometry-join.mjs'))) {
  const tsSource = fs.readFileSync(srcPath, 'utf8').replace(/\r\n/g, '\n');
  const mjsOutput = generatePdfGeometryJoinMjs(tsSource);
  fs.writeFileSync(destPath, mjsOutput, 'utf8');
  console.log('[sync-pdf-geometry-join] Synced src/infra/fulltext/pdf-geometry-join.mjs');
}
