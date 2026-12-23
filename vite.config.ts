/// <reference types="vitest/config" />
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import pkg from './package.json' with { type: 'json' };

const vendor = (names: string[]) => new RegExp(`node_modules[\\\\/](${names.join('|')})[\\\\/]`);

// `vite build --mode windows|android` builds the packaged apps into their own folders.
const PLATFORMS = ['windows', 'android'] as const;
type Platform = 'web' | (typeof PLATFORMS)[number];

export default defineConfig(({ mode }) => {
  const platform: Platform = (PLATFORMS as readonly string[]).includes(mode) ? (mode as Platform) : 'web';
  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        // The packaged apps carry their files: no service worker or web manifest.
        disable: platform !== 'web',
        // A new version waits until the user accepts it (see PwaStatus).
        registerType: 'prompt',
        injectRegister: false,
        includeAssets: ['icon.svg', 'apple-touch-icon-180x180.png'],
        manifest: {
          name: 'Πρόγραμμα Υπηρεσιών',
          short_name: 'Υπηρεσίες',
          description: 'Δίκαιος προγραμματισμός υπηρεσιών. Λειτουργεί χωρίς σύνδεση· τα δεδομένα μένουν στη συσκευή.',
          lang: 'el',
          dir: 'ltr',
          start_url: '/',
          scope: '/',
          display: 'standalone',
          orientation: 'any',
          background_color: '#f8fafc',
          theme_color: '#1f3a2e',
          icons: [
            { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
            { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
            { src: 'maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        workbox: {
          // Everything, including the on-demand chunks (import, export, charts) and
          // the PDF fonts, so every feature works offline after the first visit.
          // Browsers that load the app support woff2, so the .woff fallbacks are skipped.
          globPatterns: ['**/*.{js,css,html,svg,png,woff2,ttf}'],
          maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
          navigateFallback: 'index.html',
          cleanupOutdatedCaches: true,
        },
      }),
    ],
    define: { __APP_VERSION__: JSON.stringify(pkg.version), __APP_PLATFORM__: JSON.stringify(platform) },
    build: {
      outDir: platform === 'web' ? 'dist' : `dist-${platform}`,
      rolldownOptions: {
        output: {
          // Long-lived library chunks: an app update does not re-download them.
          codeSplitting: {
            groups: [
              { name: 'react', test: vendor(['react', 'react-dom', 'scheduler', 'react-router', 'react-router-dom', 'cookie', 'set-cookie-parser']), priority: 30 },
              { name: 'data', test: vendor(['dexie', 'dexie-react-hooks', 'zod', 'zustand']), priority: 20 },
              { name: 'dates', test: vendor(['date-fns']), priority: 10 },
            ],
          },
        },
      },
      // The spreadsheet (ExcelJS, SheetJS) and PDF (pdfmake) libraries are single
      // chunks of up to ~950 kB; they load only when an import/export is used.
      chunkSizeWarningLimit: 1000,
    },
    test: {
      globals: true,
      environment: 'jsdom',
      setupFiles: ['./src/test/setup.ts'],
      alias: { 'virtual:pwa-register/react': fileURLToPath(new URL('./src/test/pwaRegisterStub.ts', import.meta.url)) },
      include: ['src/**/*.test.{ts,tsx}'],
      // Page tests load lazy chunks (charts, Excel) on first use; with every
      // test file running in parallel that can pass the default 5 s.
      testTimeout: 15_000,
    },
  };
});
