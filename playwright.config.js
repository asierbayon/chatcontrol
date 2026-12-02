import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './web/tests', testMatch: '*.browser.js', fullyParallel: false,
  use: { baseURL: 'http://127.0.0.1:4173', browserName: 'chromium', channel: process.env.CI ? undefined : 'chrome', headless: true },
  webServer: { command: 'npm run preview', url: 'http://127.0.0.1:4173', reuseExistingServer: !process.env.CI },
  reporter: 'list'
});
