import { defineConfig } from '@playwright/test';

/**
 * Tests of the packaged apps (no web server): `npm run e2e:windows` runs the
 * Windows app from source and, once built, the packaged program in release/.
 */
export default defineConfig({
  testDir: './e2e-apps',
  outputDir: './test-results/apps',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  workers: 1,
  reporter: [['list']],
});
