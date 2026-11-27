import { defineConfig, devices } from '@playwright/test';

// Tests the BUILT hosted-demo site (npm run build:showcase), served by e2e/showcase/static-server.mjs on :4310. Not the dev server.
export default defineConfig({
  testDir: './e2e/showcase',
  testMatch: /.*\.spec\.ts/,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 180_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: { baseURL: 'http://localhost:4310', viewport: { width: 1366, height: 768 }, screenshot: 'only-on-failure', trace: 'retain-on-failure', actionTimeout: 15_000, navigationTimeout: 30_000 },
  webServer: { command: 'node e2e/showcase/static-server.mjs', url: 'http://localhost:4310', reuseExistingServer: true, timeout: 30_000 },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 768 } } }],
});
