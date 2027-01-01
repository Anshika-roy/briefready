// Playwright E2E configuration for BriefReady.
// Install Playwright separately when running E2E locally:
//   npm install -D @playwright/test && npx playwright install chromium
//   npx playwright test
export default {
  testDir: './e2e',
  timeout: 30_000,
  retries: 0,
  use: {
    baseURL: process.env.E2E_BASE_URL || 'http://127.0.0.1:8000',
    headless: true,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
}
