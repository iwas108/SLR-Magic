import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@/test-support': path.resolve(__dirname, 'test-support'),
      '@': path.resolve(__dirname, 'src'),
    },
  },
  test: {
    globalSetup: ['./vitest.global-setup.ts'],
    include: ['src/**/*.test.ts'],
    environment: 'node',
    allowOnly: false,
    testTimeout: 30000,
    hookTimeout: 30000,
    maxWorkers: 3,
    coverage: {
      provider: 'v8',
      include: ['src/domain/**/*.ts', 'src/application/**/*.ts'],
      exclude: [
        'src/**/*.test.ts',
        'src/**/__tests__/**',
        'src/**/*-types.ts',
        'src/domain/journey/types.ts',
        'src/application/ports/**/*.ts',
        'src/application/use-cases/*-dto.ts',
      ],
      // Non-regressing Phase 0 baseline (inherited Workbench files to close to 100%/85% in Phase 1)
      thresholds: {
        'src/domain/**/*.ts': {
          branches: 98,
          functions: 99,
          lines: 99,
          statements: 99,
        },
        'src/application/**/*.ts': {
          branches: 80,
          functions: 85,
          lines: 85,
          statements: 85,
        },
      },
    },
  },
});
