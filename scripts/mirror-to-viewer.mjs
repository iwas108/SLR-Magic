import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const ideDir = path.join(rootDir, 'slr-ide');
const viewerDir = path.join(rootDir, 'slr-viewer');

console.log('🔄 Starting SLR Code Mirroring (slr-ide -> slr-viewer)...');

// Helper to ensure target directory exists
function ensureDir(targetPath) {
  const dir = path.dirname(targetPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

// Helper to copy a single file with optional comment header
function copyFile(src, dest) {
  if (!fs.existsSync(src)) {
    console.warn(`⚠️ Source file not found: ${src}`);
    return false;
  }
  ensureDir(dest);
  const content = fs.readFileSync(src, 'utf8');
  fs.writeFileSync(dest, content, 'utf8');
  console.log(`  ✓ Mirrored: ${path.relative(rootDir, src)} -> ${path.relative(rootDir, dest)}`);
  return true;
}

// Helper to recursively copy a directory
function copyDir(srcDir, destDir, excludeNames = []) {
  if (!fs.existsSync(srcDir)) {
    console.warn(`⚠️ Source directory not found: ${srcDir}`);
    return;
  }
  if (!fs.existsSync(destDir)) {
    fs.mkdirSync(destDir, { recursive: true });
  }

  const entries = fs.readdirSync(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    if (excludeNames.includes(entry.name)) {
      continue;
    }
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);

    if (entry.isDirectory()) {
      copyDir(srcPath, destPath, excludeNames);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
      console.log(`  ✓ Mirrored: ${path.relative(rootDir, srcPath)} -> ${path.relative(rootDir, destPath)}`);
    }
  }
}

// 1. Mirror Pure Services & Domain Calculators
console.log('\n[1/5] Mirroring Pure Services & Domain Calculators...');
copyFile(
  path.join(ideDir, 'src/lib/services/cohort-metrics.ts'),
  path.join(viewerDir, 'src/lib/services/cohort-metrics.ts')
);
copyFile(
  path.join(ideDir, 'src/lib/services/taxonomy-resolver.ts'),
  path.join(viewerDir, 'src/lib/services/taxonomy-resolver.ts')
);
copyFile(
  path.join(ideDir, 'src/lib/services/trace-normalizer.ts'),
  path.join(viewerDir, 'src/lib/services/trace-normalizer.ts')
);
copyFile(
  path.join(ideDir, 'src/lib/services/cohort-data-source.ts'),
  path.join(viewerDir, 'src/lib/services/cohort-data-source.ts')
);
copyFile(
  path.join(ideDir, 'src/lib/services/prisma-svg-generator.ts'),
  path.join(viewerDir, 'src/lib/services/prisma-svg-generator.ts')
);
copyFile(
  path.join(ideDir, 'src/lib/services/pdf-export-service.ts'),
  path.join(viewerDir, 'src/lib/services/pdf-export-service.ts')
);
copyFile(
  path.join(ideDir, 'src/lib/inter-rater/adjudication-calculations.ts'),
  path.join(viewerDir, 'src/lib/inter-rater/adjudication-calculations.ts')
);
copyFile(
  path.join(ideDir, 'src/lib/sync-utils.ts'),
  path.join(viewerDir, 'src/lib/sync-utils.ts')
);
copyFile(
  path.join(ideDir, 'src/lib/services/ecosystem-data.ts'),
  path.join(viewerDir, 'src/lib/services/ecosystem-data.ts')
);

// 2. Mirror Types
console.log('\n[2/5] Mirroring Types...');
copyFile(
  path.join(ideDir, 'src/types/index.ts'),
  path.join(viewerDir, 'src/types/index.ts')
);

// 3. Mirror Visualizer Module (All 18 Chart Generators, Hooks, Constants, Types)
console.log('\n[3/5] Mirroring Visualizer Module...');
copyDir(
  path.join(ideDir, 'src/components/features/modals/visualizer'),
  path.join(viewerDir, 'src/components/final-cohort/visualizer')
);

console.log('\n[3b/6] Mirroring PDF Proof-Highlighting Engine, Hooks & Viewer...');
copyDir(
  path.join(ideDir, 'src/lib/pdf'),
  path.join(viewerDir, 'src/lib/pdf'),
  ['__tests__']
);
copyDir(
  path.join(ideDir, 'src/hooks/pdf-viewer'),
  path.join(viewerDir, 'src/hooks/pdf-viewer'),
  []
);
copyDir(
  path.join(ideDir, 'src/components/features/pdf-viewer'),
  path.join(viewerDir, 'src/components/features/pdf-viewer'),
  ['pdfjs-runtime.ts']
);

// 4. Mirror Modals
console.log('\n[4/5] Mirroring Modals...');
copyFile(
  path.join(ideDir, 'src/components/features/modals/EcosystemModal.tsx'),
  path.join(viewerDir, 'src/components/modals/EcosystemModal.tsx')
);
copyFile(
  path.join(ideDir, 'src/components/features/modals/VisualizerModal.tsx'),
  path.join(viewerDir, 'src/components/final-cohort/VisualizerModal.tsx')
);
copyFile(
  path.join(ideDir, 'src/components/features/modals/LlmContextBuilderModal.tsx'),
  path.join(viewerDir, 'src/components/final-cohort/LlmContextBuilderModal.tsx')
);
copyFile(
  path.join(ideDir, 'src/components/features/modals/PrismaConfigModal.tsx'),
  path.join(viewerDir, 'src/components/features/modals/PrismaConfigModal.tsx')
);
copyFile(
  path.join(ideDir, 'src/components/features/modals/PrismaConfigModal.tsx'),
  path.join(viewerDir, 'src/components/scientific-rigor/PrismaConfigModal.tsx')
);
copyFile(
  path.join(ideDir, 'src/components/features/modals/ScientificRigorLlmModal.tsx'),
  path.join(viewerDir, 'src/components/features/modals/ScientificRigorLlmModal.tsx')
);
copyFile(
  path.join(ideDir, 'src/components/features/modals/ScientificRigorLlmModal.tsx'),
  path.join(viewerDir, 'src/components/scientific-rigor/ScientificRigorLlmModal.tsx')
);
copyFile(
  path.join(ideDir, 'src/components/features/pre-calibration/AdjudicationInspectionModal.tsx'),
  path.join(viewerDir, 'src/components/scientific-rigor/AdjudicationInspectionModal.tsx')
);
copyFile(
  path.join(ideDir, 'src/components/features/insight-export/CohortPaperDetailsModal.tsx'),
  path.join(viewerDir, 'src/components/final-cohort/CohortPaperDetailsModal.tsx')
);

// 5. Mirror Presentation Panels
console.log('\n[5/6] Mirroring Feature Panels...');
copyFile(
  path.join(ideDir, 'src/components/features/insight-export/PrismaFlowDiagram.tsx'),
  path.join(viewerDir, 'src/components/scientific-rigor/PrismaFlowDiagram.tsx')
);
copyFile(
  path.join(ideDir, 'src/components/features/insight-export/AccountingPanel.tsx'),
  path.join(viewerDir, 'src/components/accounting/AccountingPanel.tsx')
);
copyFile(
  path.join(ideDir, 'src/components/features/pre-calibration/StageComparisonPanel.tsx'),
  path.join(viewerDir, 'src/components/scientific-rigor/StageComparisonPanel.tsx')
);
copyFile(
  path.join(ideDir, 'src/components/features/pre-calibration/PoolMetricsPanel.tsx'),
  path.join(viewerDir, 'src/components/scientific-rigor/PoolMetricsPanel.tsx')
);
copyFile(
  path.join(ideDir, 'src/components/features/pre-calibration/BlindedAdjudicationPanel.tsx'),
  path.join(viewerDir, 'src/components/scientific-rigor/BlindedAdjudicationPanel.tsx')
);

// 6. Mirror Public Static Assets (Selective Font Optimization)
console.log('\n[6/6] Mirroring Optimized WOFF2 Fonts (Zero CDN Offline Assets)...');
const allowedFonts = [
  'cmu-serif-500-roman.woff2',
  'cmu-serif-500-italic.woff2',
  'cmu-serif-700-roman.woff2',
  'cmu-serif-700-italic.woff2',
  'stix-two-text-400-normal.woff2',
  'stix-two-text-700-normal.woff2',
  'eb-garamond-400-normal.woff2',
  'eb-garamond-700-normal.woff2',
  'carlito-400-normal.woff2',
  'carlito-700-normal.woff2',
  'roboto-400-normal.woff2',
  'roboto-700-normal.woff2',
];

const srcFontDir = path.join(ideDir, 'public/fonts');
const destFontDir = path.join(viewerDir, 'public/fonts');
ensureDir(destFontDir);

// Copy allowed fonts
for (const font of allowedFonts) {
  const src = path.join(srcFontDir, font);
  const dest = path.join(destFontDir, font);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, dest);
    console.log(`  ✓ Mirrored core font: ${font}`);
  } else {
    console.warn(`  ⚠️ Font missing in source: ${font}`);
  }
}

// Prune any unallowed fonts in destination directory
if (fs.existsSync(destFontDir)) {
  const existingFiles = fs.readdirSync(destFontDir);
  for (const file of existingFiles) {
    if (!allowedFonts.includes(file)) {
      const filePath = path.join(destFontDir, file);
      try {
        fs.unlinkSync(filePath);
        console.log(`  🗑️ Pruned unreferenced font: ${file}`);
      } catch (err) {
        console.warn(`  ⚠️ Failed to prune ${file}:`, err);
      }
    }
  }
}

console.log('\n✨ Code Mirroring Complete! All shared components, services, and offline assets are synchronized.\n');

