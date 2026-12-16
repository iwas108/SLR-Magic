import fs from 'node:fs';
import path from 'node:path';
import * as esbuild from 'esbuild';
import postcss from 'postcss';
import tailwindcss from '@tailwindcss/postcss';

const ideDir = path.resolve(import.meta.dirname, '..');
const entryFile = path.resolve(ideDir, 'src/explorer/workbench-standalone-entry.tsx');
const cssInputFile = path.resolve(ideDir, 'src/app/globals.css');
const outJsFile = path.resolve(ideDir, 'src/infra/visual/explorer-bundle.generated.txt');
const outCssFile = path.resolve(ideDir, 'src/infra/visual/explorer-styles.generated.txt');

if (!fs.existsSync(entryFile)) {
  console.error(`[build-explorer-bundle] Missing entry: ${entryFile}`);
  process.exit(1);
}

const stubDir = path.resolve(ideDir, 'src/explorer/stubs');

const result = await esbuild.build({
  entryPoints: [entryFile],
  bundle: true,
  write: false,
  format: 'iife',
  platform: 'browser',
  target: ['es2020'],
  jsx: 'automatic',
  minify: true,
  treeShaking: true,
  define: {
    'process.env.NODE_ENV': '"production"',
  },
  alias: {
    '@/ui/components/pdfjs-runtime': path.resolve(stubDir, 'pdfjs-inline-runtime.ts'),
    'next/dynamic': path.resolve(stubDir, 'next-dynamic.tsx'),
    'next/link': path.resolve(stubDir, 'next-link.tsx'),
    'next/navigation': path.resolve(stubDir, 'next-navigation.ts'),
    '@': path.resolve(ideDir, 'src'),
  },
});

const rawCode = result.outputFiles[0]?.text ?? '';
const safeCode = rawCode
  .replace(/<\/script/gi, '<\\/script')
  .replace(/%PDF-/g, '\\x25PDF-')
  .replace(/HOME:"\/home\/web_user"/g, 'HOME:"/"')
  .replace(/\t\\\\/g, '\\t\\\\');

if (!safeCode.includes('initializeFromPort')) {
  console.error('[build-explorer-bundle] Inline pdfjs worker missing from explorer bundle.');
  process.exit(1);
}
if (safeCode.includes('%PDF-') || safeCode.includes('/home/web_user')) {
  console.error('[build-explorer-bundle] Forbidden PDF header or /home/web_user literal remained in bundle.');
  process.exit(1);
}

const rawCss = fs.readFileSync(cssInputFile, 'utf8');

const postcssResult = await postcss([tailwindcss()]).process(rawCss, {
  from: cssInputFile,
});
const safeCss = postcssResult.css
  .replace(/\/\*![\s\S]*?\*\//g, '')
  .replace(/https?:\/\/[^\s"'*)]+/gi, '');

fs.mkdirSync(path.dirname(outJsFile), { recursive: true });
fs.writeFileSync(outJsFile, safeCode, 'utf8');
fs.writeFileSync(outCssFile, safeCss, 'utf8');
console.log(
  `[build-explorer-bundle] JS=${safeCode.length} bytes, CSS=${safeCss.length} bytes -> ${path.relative(ideDir, outJsFile)}`
);
