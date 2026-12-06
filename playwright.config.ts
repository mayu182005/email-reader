// E2E setup (change 001, "E2E setup"): `npm run test:e2e` runs `next build` once, then Playwright
// starts two servers from that build. Run `npm run build` first if you call `playwright test` directly.
import { defineConfig, devices } from '@playwright/test';

const INBOX_PORT = 3100; // AC-1 to AC-5: no simulated arrivals, exactly the 6 fixture messages
const POLLING_PORT = 3101; // AC-7: new mail every 3 s, dashboard polls every 5 s

const baseEnv = { MAIL_PROVIDER: 'mock', MOCK_GRAPH_FAILURE: 'none', MOCK_GRAPH_LATENCY_MS: '0' };

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: 'list',
  use: { trace: 'on-first-retry' },
  projects: [
    {
      name: 'chromium',
      testIgnore: 'polling.spec.ts',
      use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${INBOX_PORT}` },
    },
    {
      name: 'polling',
      testMatch: 'polling.spec.ts',
      use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${POLLING_PORT}` },
    },
  ],
  webServer: [
    {
      command: `npx next start -p ${INBOX_PORT}`,
      url: `http://localhost:${INBOX_PORT}`,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
      env: { ...baseEnv, MOCK_NEW_MAIL_EVERY_SECONDS: '0' },
    },
    {
      command: `npx next start -p ${POLLING_PORT}`,
      url: `http://localhost:${POLLING_PORT}`,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
      env: { ...baseEnv, MOCK_NEW_MAIL_EVERY_SECONDS: '3', POLL_INTERVAL_SECONDS: '5' },
    },
  ],
});
