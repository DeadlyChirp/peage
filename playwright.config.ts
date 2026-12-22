import { defineConfig } from '@playwright/test';

/** Runs the built page on the real Worker code (wrangler dev), so the barrier in these tests is not a stand-in. */
export default defineConfig({
  testDir: 'e2e',
  timeout: 40_000,
  workers: 2,
  use: { baseURL: 'http://localhost:8842', channel: 'chrome', locale: 'fr-FR' },
  webServer: { command: 'npx wrangler dev --port 8842 --var SANDBOXES_PER_VISITOR_HOUR:1000', url: 'http://localhost:8842', reuseExistingServer: true, timeout: 60_000 },
  projects: [
    { name: 'phone', use: { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } },
    { name: 'desktop', use: { viewport: { width: 1280, height: 800 } } },
  ],
});
