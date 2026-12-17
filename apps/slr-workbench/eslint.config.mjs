import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      'max-lines': [
        'error',
        { max: 300, skipBlankLines: false, skipComments: false },
      ],
    },
  },
  {
    files: ['src/domain/**/*.ts'],
    ignores: ['src/domain/__tests__/**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '@/application/*',
                '@/infra/*',
                '@/api/*',
                '@/ui/*',
                '@/worker/*',
                '../../application/*',
                '../../infra/*',
                '../../api/*',
                '../../ui/*',
                '../../worker/*',
                'next',
                'next/*',
                'react',
                'react-dom',
                'better-sqlite3',
                'drizzle-orm',
                'drizzle-orm/*',
                'fs',
                'node:fs',
                'path',
                'node:path',
                'crypto',
                'node:crypto',
              ],
              message:
                'domain/ must remain pure TypeScript with zero imports from other layers or I/O modules.',
            },
          ],
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "CallExpression[callee.object.name='Date'][callee.property.name='now']",
          message:
            'Pass current time into domain functions instead of calling Date.now().',
        },
        {
          selector:
            "CallExpression[callee.object.name='Math'][callee.property.name='random']",
          message:
            'Pass seeded randomness into domain functions instead of calling Math.random().',
        },
      ],
    },
  },
  {
    files: ['src/application/**/*.ts'],
    ignores: ['src/application/__tests__/**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '@/infra/*',
                '@/api/*',
                '@/ui/*',
                '@/worker/*',
                '../infra/*',
                '../api/*',
                '../ui/*',
                '../worker/*',
                '../../infra/*',
                '../../api/*',
                '../../ui/*',
                '../../worker/*',
                'next',
                'next/*',
                'react',
                'react-dom',
                'better-sqlite3',
                'drizzle-orm',
                'drizzle-orm/*',
              ],
              message:
                'application/ may only depend on domain/ and its own port interfaces.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/ui/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '@/infra/*',
                '@/application/*',
                '@/api/*',
                '@/worker/*',
                '../infra/*',
                '../application/*',
                '../api/*',
                '../worker/*',
                '../../infra/*',
                '../../application/*',
                '../../api/*',
                '../../worker/*',
                'better-sqlite3',
                'drizzle-orm',
                'drizzle-orm/*',
                'fs',
                'node:fs',
              ],
              message:
                'ui/ cannot import from infra/, application/, api/, or worker/; call /api/* via fetch.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: [
      'src/ui/screens/CodingScreen.tsx',
      'src/ui/screens/coding/**/*',
      'src/ui/screens/DuplicatesScreen.tsx',
      'src/ui/screens/FullTextsScreen.tsx',
      'src/ui/screens/fulltexts/**/*',
      'src/ui/screens/ProjectsScreen.tsx',
      'src/ui/screens/ProtocolScreen.tsx',
      'src/ui/screens/protocol/**/*',
      'src/ui/screens/RecordsScreen.tsx',
      'src/ui/screens/identification/**/*',
      'src/ui/screens/ReportsScreen.tsx',
      'src/ui/screens/reports/**/*',
      'src/ui/screens/ReviewScreen.tsx',
      'src/ui/screens/screening/**/*',
      'src/ui/screens/RunsScreen.tsx',
      'src/ui/screens/SnowballScreen.tsx',
      'src/ui/screens/snowball/**/*',
      'src/ui/screens/ValidationScreen.tsx',
      'src/ui/screens/ValidationAgreementPanel.tsx',
      'src/ui/screens/ValidationBlindReaderPane.tsx',
      'src/ui/screens/ValidationSamplesPanel.tsx',
      'src/ui/screens/ValidationV1ComparisonPanel.tsx',
    ],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: 'Literal[value=/text-\\[(10|11)px\\]/]',
          message:
            'text-[10px] and text-[11px] are banned. Use text-xs (12px) for badges/hints or text-[13px]/text-sm for metadata.',
        },
        {
          selector: 'TemplateElement[value.raw=/text-\\[(10|11)px\\]/]',
          message:
            'text-[10px] and text-[11px] are banned. Use text-xs (12px) for badges/hints or text-[13px]/text-sm for metadata.',
        },
      ],
    },
  },
  {
    files: ['src/api/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '@/ui/*',
                '../ui/*',
                '@/infra/repositories/*',
                '@/infra/db/*',
                'better-sqlite3',
                'drizzle-orm',
                'drizzle-orm/*',
              ],
              message:
                'api/ route handlers cannot contain SQL or import repositories/ORM directly; invoke a use case via infra/container.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/infra/**/*.ts'],
    ignores: [
      'src/infra/repositories/**/*.ts',
      'src/infra/db/**/*.ts',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['drizzle-orm', 'drizzle-orm/*', '@/infra/db/schema'],
              message:
                'All SQL and Drizzle queries must live in infra/repositories/ or infra/db/.',
            },
          ],
        },
      ],
    },
  }
);
