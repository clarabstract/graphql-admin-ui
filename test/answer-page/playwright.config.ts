import { defineConfig } from '@playwright/test';

// Run with: npx playwright test -c test/answer-page
export default defineConfig({
  testDir: '.',
  workers: 1,
  reporter: 'list',
  use: { browserName: 'chromium', channel: 'chrome', headless: true },
});
