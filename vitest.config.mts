import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': r('./src'),
      // `server-only` throws outside a React Server Components build; stub it for unit tests.
      'server-only': r('./tests/stubs/server-only.ts'),
    },
  },
  test: {
    include: ['tests/unit/**/*.test.{ts,tsx}'],
    // Default is node; component tests opt in with `// @vitest-environment jsdom`.
    environment: 'node',
    setupFiles: ['./tests/setup.ts'],
    // Change 001: no simulated arrivals in unit tests unless a test turns them on (NFR-4).
    env: { MOCK_NEW_MAIL_EVERY_SECONDS: '0' },
  },
});
