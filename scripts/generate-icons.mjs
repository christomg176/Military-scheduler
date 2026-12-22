// Renders the PWA icons in public/ from the app's SVG mark, using Playwright's
// Chromium (already a dev dependency). Run with: npm run icons
import { chromium } from '@playwright/test';
import { writeFile } from 'node:fs/promises';

const mark = '<path d="M16 20h32M16 32h32M16 44h20" stroke="#e8f0ea" stroke-width="5" stroke-linecap="round"/><circle cx="46" cy="44" r="5" fill="#d9a441"/>';
// Rounded tile, as in public/icon.svg.
const rounded = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#1f3a2e"/>${mark}</svg>`;
// Maskable: full-bleed background, mark shrunk into the 80% safe zone.
const maskable = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#1f3a2e"/><g transform="translate(9.6 9.6) scale(0.7)">${mark}</g></svg>`;

const icons = [
  { file: 'pwa-192x192.png', svg: rounded, size: 192 },
  { file: 'pwa-512x512.png', svg: rounded, size: 512 },
  { file: 'maskable-512x512.png', svg: maskable, size: 512 },
  { file: 'apple-touch-icon-180x180.png', svg: maskable, size: 180 },
];

const browser = await chromium.launch();
try {
  for (const { file, svg, size } of icons) {
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    await page.setContent(`<html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`);
    await writeFile(new URL(`../public/${file}`, import.meta.url), await page.screenshot({ omitBackground: true }));
    await page.close();
    console.log(`public/${file}`);
  }
} finally {
  await browser.close();
}
