import { defineConfig, devices } from '@playwright/test';
import { BASE_URL, E2E_PORT, SERVER_ENV } from './e2e/env';

/**
 * End-to-end tests against a production build (`npm run build` first).
 * The database is prepared by `npx tsx e2e/prepare.ts` (see npm run test:e2e).
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 2,
  retries: 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: BASE_URL,
    trace: 'off',
    // Use a locally installed Chromium when the bundled one is absent.
    launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {},
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'phone', use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, isMobile: false } },
  ],
  webServer: {
    command: `npx next start -p ${E2E_PORT}`,
    url: `${BASE_URL}/login`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: { ...SERVER_ENV, NODE_ENV: 'production' } as Record<string, string>,
  },
});
