import { defineConfig } from '@playwright/test';

// Chrome as installed. Every test starts its own fake service and issuer
// on free ports, so they can run side by side.
export default defineConfig({
  testDir: 'test/browser',
  timeout: 30_000,
  fullyParallel: true,
  workers: 4,
  reporter: 'list',
  use: {
    browserName: 'chromium',
    channel: 'chrome',
    headless: true,
    timezoneId: 'America/Vancouver',
    locale: 'en-CA',
  },
});
