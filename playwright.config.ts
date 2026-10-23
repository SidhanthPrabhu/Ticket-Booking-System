import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: 'tests/browser',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 45000,
  reporter: 'list',
  use: {
    baseURL: process.env.BROWSER_BASE_URL || 'http://localhost:3000',
    browserName: 'chromium',
    viewport: { width: 1365, height: 900 },
    trace: 'off',
  },
  outputDir: 'test-results',
});
