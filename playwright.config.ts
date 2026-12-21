import { defineConfig, devices } from '@playwright/test';

const workerPort = Number(process.env.WORKER_PORT ?? 3000);
const workerBaseUrl = process.env.WORKER_BASE_URL ?? `http://localhost:${workerPort}`;

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { outputFolder: 'playwright-report', open: 'never' }]] : 'list',
  use: {
    baseURL: workerBaseUrl,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
  webServer: {
    command: `node ../../node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port ${workerPort}`,
    url: workerBaseUrl,
    cwd: './apps/worker-portal',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8080/api/v1',
      NEXT_PUBLIC_KEYCLOAK_URL: '',
      NEXT_DIST_DIR: `e2e-dist-${workerPort}`,
    },
  },
});
