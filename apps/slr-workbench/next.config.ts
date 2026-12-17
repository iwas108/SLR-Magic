import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  distDir: process.env.NEXT_DIST_DIR ?? '.next',
  serverExternalPackages: ['better-sqlite3'],
  transpilePackages: ['@slr-magic/contracts', '@slr-magic/visual'],
  reactStrictMode: true,
  devIndicators: false,
  outputFileTracingExcludes: {
    '*': ['**/test-support/**', './test-support/**', '../test-support/**'],
  },
  env: {
    SLR_E2E: process.env.SLR_E2E === '1' ? '1' : '0',
    ...(process.env.VITEST ? { VITEST: '1' } : {}),
  },
};

export default nextConfig;
