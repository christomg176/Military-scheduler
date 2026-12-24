// Renders the PWA icons in public/ and the Android launcher icons and splash
// screens from the app's SVG mark, using Playwright's Chromium (already a dev
// dependency). Run with: npm run icons
import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';

const mark = '<path d="M16 20h32M16 32h32M16 44h20" stroke="#e8f0ea" stroke-width="5" stroke-linecap="round"/><circle cx="46" cy="44" r="5" fill="#d9a441"/>';
// Rounded tile, as in public/icon.svg.
const rounded = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#1f3a2e"/>${mark}</svg>`;
// Maskable: full-bleed background, mark shrunk into the 80% safe zone.
const maskable = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#1f3a2e"/><g transform="translate(9.6 9.6) scale(0.7)">${mark}</g></svg>`;

const BRAND = '#1f3a2e';
// Android adaptive icon foreground: 108dp canvas, mark inside the 66dp safe zone.
const foreground = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108"><g transform="translate(15.6 15.6) scale(1.2)">${mark}</g></svg>`;
// Older launchers: round icon.
const round = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="32" fill="${BRAND}"/><g transform="translate(6.4 6.4) scale(0.8)">${mark}</g></svg>`;
// Splash: the mark centred on the brand colour, about a third of the short side.
const splash = (w, h) => {
  const side = Math.min(w, h) * 0.35;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="${BRAND}"/><g transform="translate(${(w - side) / 2} ${(h - side) / 2}) scale(${side / 64})">${mark}</g></svg>`;
};

// Microsoft Store (MSIX) tiles: the rounded icon centred on a transparent
// canvas; Windows fills the tile with the manifest's BackgroundColor (the brand colour).
const tile = (w, h, share) => {
  const side = Math.min(w, h) * share;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><g transform="translate(${(w - side) / 2} ${(h - side) / 2}) scale(${side / 64})"><rect width="64" height="64" rx="14" fill="${BRAND}"/>${mark}</g></svg>`;
};
const APPX = '../build-resources/appx';
const SCALES = { 100: 1, 200: 2, 400: 4 };
const appx = [
  // Store listing and installer logo.
  ...[100, 125, 150, 200, 400].map((scale) => ({ file: `${APPX}/StoreLogo.scale-${scale}.png`, svg: rounded, size: Math.round((50 * scale) / 100) })),
  // Start menu list, taskbar, title bar.
  ...Object.entries(SCALES).map(([scale, k]) => ({ file: `${APPX}/Square44x44Logo.scale-${scale}.png`, svg: rounded, size: 44 * k })),
  ...[16, 24, 32, 48, 256].flatMap((size) => [
    { file: `${APPX}/Square44x44Logo.targetsize-${size}.png`, svg: rounded, size },
    { file: `${APPX}/Square44x44Logo.targetsize-${size}_altform-unplated.png`, svg: rounded, size },
  ]),
  // Start menu tiles.
  ...Object.entries(SCALES).flatMap(([scale, k]) => [
    { file: `${APPX}/SmallTile.scale-${scale}.png`, svg: tile(71, 71, 0.6), size: 71 * k },
    { file: `${APPX}/Square150x150Logo.scale-${scale}.png`, svg: tile(150, 150, 0.45), size: 150 * k },
    { file: `${APPX}/Wide310x150Logo.scale-${scale}.png`, svg: tile(310, 150, 0.45), size: [310 * k, 150 * k] },
    { file: `${APPX}/LargeTile.scale-${scale}.png`, svg: tile(310, 310, 0.4), size: 310 * k },
  ]),
];

const RES = '../android/app/src/main/res';
const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
const SPLASH = { mdpi: [320, 480], hdpi: [480, 800], xhdpi: [720, 1280], xxhdpi: [960, 1600], xxxhdpi: [1280, 1920] };

const icons = [
  { file: '../public/pwa-192x192.png', svg: rounded, size: 192 },
  { file: '../public/pwa-512x512.png', svg: rounded, size: 512 },
  { file: '../public/maskable-512x512.png', svg: maskable, size: 512 },
  { file: '../public/apple-touch-icon-180x180.png', svg: maskable, size: 180 },
  ...Object.entries(DENSITIES).flatMap(([d, k]) => [
    { file: `${RES}/mipmap-${d}/ic_launcher.png`, svg: rounded, size: 48 * k },
    { file: `${RES}/mipmap-${d}/ic_launcher_round.png`, svg: round, size: 48 * k },
    { file: `${RES}/mipmap-${d}/ic_launcher_foreground.png`, svg: foreground, size: 108 * k },
  ]),
  ...Object.entries(SPLASH).flatMap(([d, [w, h]]) => [
    { file: `${RES}/drawable-port-${d}/splash.png`, svg: splash(w, h), size: [w, h] },
    { file: `${RES}/drawable-land-${d}/splash.png`, svg: splash(h, w), size: [h, w] },
  ]),
  { file: `${RES}/drawable/splash.png`, svg: splash(480, 320), size: [480, 320] },
  ...appx,
];

await mkdir(new URL(APPX, import.meta.url), { recursive: true });
const browser = await chromium.launch();
try {
  for (const { file, svg, size } of icons) {
    const [width, height] = Array.isArray(size) ? size : [size, size];
    const page = await browser.newPage({ viewport: { width, height } });
    await page.setContent(`<html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${width}" height="${height}" style="display:block" `)}</body></html>`);
    await writeFile(new URL(file, import.meta.url), await page.screenshot({ omitBackground: true }));
    await page.close();
    console.log(file.replace(/^\.\.\//, ''));
  }
} finally {
  await browser.close();
}
