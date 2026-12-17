import { defineConfig } from 'vitest/config';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export default defineConfig({
  resolve: {
    alias: {
      'next/dynamic': path.resolve(__dirname, '../slr-workbench/src/explorer/stubs/next-dynamic.tsx'),
      'next/link': path.resolve(__dirname, '../slr-workbench/src/explorer/stubs/next-link.tsx'),
      'next/navigation': path.resolve(__dirname, '../slr-workbench/src/explorer/stubs/next-navigation.ts'),
      '@viewer': path.resolve(__dirname, './src'),
      '@': path.resolve(__dirname, '../slr-workbench/src'),
      '@slr-magic/contracts': path.resolve(__dirname, '../../packages/slr-contracts/src/index.ts'),
      '@slr-magic/visual': path.resolve(__dirname, '../../packages/slr-visual/src/index.ts'),
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
