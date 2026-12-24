// Renders the PWA icons in public/ and the Android launcher icons and splash
// screens from the app's SVG mark, using Playwright's Chromium (already a dev
// dependency). Run with: npm run icons
import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';

// The logo: a green shield with a calendar and a gold check-marked day, drawn
// on a 341 x 398 canvas (the shield's own size).
const SHIELD = { w: 341, h: 398 };
const GREEN = '#354b35';
const LIGHT = '#f4f5f0';
const GOLD = '#c5a45d';
const cells = [
  [86, 151], [132, 151], [177, 151], [223, 151],
  [86, 197], [132, 197],
  [86, 242], [132, 242],
].map(([x, y]) => `<rect x="${x}" y="${y}" width="33" height="34" rx="7" fill="${GREEN}"/>`).join('');
const logo =
  `<path d="M60 0H281C316 0 341 25 341 60V200C341 300 230 398 170.5 398C111 398 0 300 0 200V60C0 25 25 0 60 0Z" fill="${GREEN}"/>` +
  `<rect x="117" y="62" width="15" height="34" rx="7.5" fill="${LIGHT}"/><rect x="208.5" y="62" width="15" height="34" rx="7.5" fill="${LIGHT}"/>` +
  `<rect x="66" y="83" width="210" height="213" rx="21" fill="${LIGHT}"/><rect x="66" y="119" width="210" height="12" fill="${GREEN}"/>` +
  cells +
  `<rect x="177" y="197" width="79" height="79" rx="10" fill="${GOLD}"/>` +
  `<path d="M196 238L211 253L238 221" fill="none" stroke="${GREEN}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>`;
/**
 * The shield centred on a w x h canvas, `share` of the shorter side high, on
 * `background` (a colour, 'circle:<colour>' for a round plate, or none = transparent).
 */
const art = (w, h, share, background) => {
  const k = (Math.min(w, h) * share) / SHIELD.h;
  const x = (w - SHIELD.w * k) / 2;
  const y = (h - SHIELD.h * k) / 2;
  let plate = '';
  if (background?.startsWith('circle:')) plate = `<circle cx="${w / 2}" cy="${h / 2}" r="${Math.min(w, h) / 2}" fill="${background.slice(7)}"/>`;
  else if (background) plate = `<rect width="${w}" height="${h}" fill="${background}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">${plate}<g transform="translate(${+x.toFixed(2)} ${+y.toFixed(2)}) scale(${+k.toFixed(5)})">${logo}</g></svg>`;
};

// The shield alone, transparent around it (app icon, favicon, Windows).
const plain = art(64, 64, 0.94);
// Maskable (PWA): full-bleed light background, the shield inside the 80% safe zone.
const maskable = art(64, 64, 0.6, LIGHT);
// iOS ignores transparency: light background.
const apple = art(64, 64, 0.72, LIGHT);
// Android adaptive icon foreground: 108dp canvas, the shield inside the 66dp safe circle
// (the background is @color/ic_launcher_background = LIGHT).
const foreground = art(108, 108, 0.5);
// Older launchers: round icon.
const round = art(64, 64, 0.62, `circle:${LIGHT}`);
// Splash: the shield centred on the light colour, about a third of the short side.
const splash = (w, h) => art(w, h, 0.35, LIGHT);

// Microsoft Store (MSIX) tiles: the shield on a transparent canvas; the
// manifest's BackgroundColor is transparent, so Windows draws no plate behind it.
const tile = (w, h, share) => art(w, h, share);
const APPX = '../build-resources/appx';
const SCALES = { 100: 1, 200: 2, 400: 4 };
const appx = [
  // Store listing and installer logo.
  ...[100, 125, 150, 200, 400].map((scale) => ({ file: `${APPX}/StoreLogo.scale-${scale}.png`, svg: plain, size: Math.round((50 * scale) / 100) })),
  // Start menu list, taskbar, title bar.
  ...Object.entries(SCALES).map(([scale, k]) => ({ file: `${APPX}/Square44x44Logo.scale-${scale}.png`, svg: plain, size: 44 * k })),
  ...[16, 24, 32, 48, 256].flatMap((size) => [
    { file: `${APPX}/Square44x44Logo.targetsize-${size}.png`, svg: plain, size },
    { file: `${APPX}/Square44x44Logo.targetsize-${size}_altform-unplated.png`, svg: plain, size },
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
  { file: '../public/pwa-192x192.png', svg: plain, size: 192 },
  { file: '../public/pwa-512x512.png', svg: plain, size: 512 },
  { file: '../public/maskable-512x512.png', svg: maskable, size: 512 },
  { file: '../public/apple-touch-icon-180x180.png', svg: apple, size: 180 },
  ...Object.entries(DENSITIES).flatMap(([d, k]) => [
    { file: `${RES}/mipmap-${d}/ic_launcher.png`, svg: plain, size: 48 * k },
    { file: `${RES}/mipmap-${d}/ic_launcher_round.png`, svg: round, size: 48 * k },
    { file: `${RES}/mipmap-${d}/ic_launcher_foreground.png`, svg: foreground, size: 108 * k },
  ]),
  ...Object.entries(SPLASH).flatMap(([d, [w, h]]) => [
    { file: `${RES}/drawable-port-${d}/splash.png`, svg: splash(w, h), size: [w, h] },
    { file: `${RES}/drawable-land-${d}/splash.png`, svg: splash(h, w), size: [h, w] },
  ]),
  { file: `${RES}/drawable/splash.png`, svg: splash(480, 320), size: [480, 320] },
  ...appx,
  // Store listing logos (uploaded in Partner Center, store/logos/).
  { file: '../store/logos/box-art-1x1-2160.png', svg: art(2160, 2160, 0.7, LIGHT), size: 2160 },
  { file: '../store/logos/app-tile-icon-1x1-300.png', svg: art(300, 300, 0.9), size: 300 },
  { file: '../store/logos/poster-art-2x3-1440x2160.png', svg: art(1440, 2160, 0.45, LIGHT), size: [1440, 2160] },
];

await mkdir(new URL(APPX, import.meta.url), { recursive: true });
await mkdir(new URL('../store/logos', import.meta.url), { recursive: true });
// The favicon / in-browser icon is the same drawing as SVG.
await writeFile(new URL('../public/icon.svg', import.meta.url), `${plain}\n`);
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
