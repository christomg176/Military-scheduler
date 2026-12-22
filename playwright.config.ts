import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests run against the production build (`vite preview`), the
 * only build with the service worker. `npm run e2e` builds first.
 */
// A port of its own, so a `npm run preview` left open on 4173 does not clash.
const PORT = 4183;

export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results',
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: 'el-GR',
    timezoneId: 'Europe/Athens',
    trace: 'retain-on-failure',
  },
  projects: [
    // The full workflow, offline and scale tests run on a laptop-sized desktop.
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 860 } } },
    // The layout sweep also runs on a large monitor, a tablet and a phone.
    { name: 'desktop-wide', use: { ...devices['Desktop Chrome'], viewport: { width: 1920, height: 1080 } }, testMatch: /layout/ },
    { name: 'tablet', use: { ...devices['Desktop Chrome'], viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, testMatch: /layout/ },
    { name: 'mobile', use: { ...devices['Pixel 7'] }, testMatch: /layout/ },
    // Dark theme (the app follows the system setting by default).
    { name: 'desktop-dark', use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 860 }, colorScheme: 'dark' }, testMatch: /layout/ },
    { name: 'mobile-dark', use: { ...devices['Pixel 7'], colorScheme: 'dark' }, testMatch: /layout/ },
  ],
  webServer: {
    command: `node node_modules/vite/bin/vite.js preview --port ${PORT} --strictPort --bypass-lock`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
