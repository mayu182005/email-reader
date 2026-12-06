import { defineConfig, devices } from '@playwright/test';

const PORT = 3100;

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'on-first-retry',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `npm run build && npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    // Change 001: arrivals off so AC-1 to AC-5 see exactly the 6 fixture messages.
    env: { MAIL_PROVIDER: 'mock', MOCK_GRAPH_FAILURE: 'none', MOCK_GRAPH_LATENCY_MS: '0', MOCK_NEW_MAIL_EVERY_SECONDS: '0' },
  },
});
