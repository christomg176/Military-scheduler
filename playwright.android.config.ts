import { defineConfig } from '@playwright/test';

/**
 * The Android app on an emulator or phone connected with adb (no web server):
 * `npm run e2e:android`, after `npm run build:android:debug` (and, for the
 * release check, `npm run build:android`). Skips when no device is connected.
 */
export default defineConfig({
  testDir: './e2e-android',
  outputDir: './test-results/android',
  timeout: 360_000,
  expect: { timeout: 30_000 },
  workers: 1,
  reporter: [['list']],
});
