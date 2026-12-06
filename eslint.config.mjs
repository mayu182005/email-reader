import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FlatCompat } from '@eslint/eslintrc';

const compat = new FlatCompat({ baseDirectory: dirname(fileURLToPath(import.meta.url)) });

const config = [
  {
    ignores: ['node_modules/**', '.next/**', 'out/**', 'coverage/**', 'playwright-report/**', 'test-results/**', 'next-env.d.ts'],
  },
  ...compat.extends('next/core-web-vitals', 'next/typescript'),
  {
    rules: {
      // NFR-1: no `any` in domain or provider code.
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },
  {
    // FR-1: UI code (pages, route handlers, components, hooks) reaches mail only through MailProvider,
    // obtained from '@/lib/mail/provider-factory'. It never touches Graph DTOs, the mapper or the mock.
    files: ['src/app/**/*.{ts,tsx}', 'src/components/**/*.{ts,tsx}', 'src/hooks/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '@/lib/mail/providers/*',
                '@/lib/mail/graph-types',
                '@/lib/mail/schemas',
                '@/lib/mail/mapper',
                '**/mocks/**',
              ],
              message: 'FR-1: UI code must use MailProvider via @/lib/mail/provider-factory, not Graph or the mock directly.',
            },
          ],
        },
      ],
    },
  },
];

export default config;
