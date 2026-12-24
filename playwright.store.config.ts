import { defineConfig } from '@playwright/test';

/** Microsoft Store screenshots: `npm run store:screenshots` → release/store-screenshots/. */
export default defineConfig({
  testDir: './store',
  outputDir: './test-results/store',
  expect: { timeout: 15_000 },
  workers: 1,
  reporter: [['list']],
});
