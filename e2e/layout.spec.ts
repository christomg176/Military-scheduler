import { expect, test } from '@playwright/test';
import { generateMonth, nextMonthStart, restoreDataset } from './data';
import { expectNoErrors, trackErrors } from './helpers';

/*
 * Runs on every screen project (phone, tablet, desktop, wide desktop). Wide
 * content (schedule grids, tables) may scroll inside its own box; the page
 * itself never scrolls sideways.
 */

const PAGES = [
  ['/', 'Αρχική'],
  ['/soldiers', 'Στρατιώτες'],
  ['/duties', 'Υπηρεσίες'],
  ['/qualifications', 'Προσόντα'],
  ['/schedule', 'Πρόγραμμα'],
  ['/schedule?view=day', 'Πρόγραμμα'],
  ['/schedule?view=month', 'Πρόγραμμα'],
  ['/schedule/new', 'Νέο πρόγραμμα'],
  ['/fairness', 'Κριτήρια δικαιοσύνης'],
  ['/statistics', 'Στατιστικά'],
  ['/availability', 'Άδειες & απουσίες'],
  ['/exits', 'Εξοδούχοι / Αδειούχοι'],
  ['/replacements', 'Αντικαταστάσεις'],
  ['/history', 'Ιστορικό'],
  ['/import', 'Εισαγωγή από Excel'],
  ['/export', 'Εξαγωγή'],
  ['/settings', 'Ρυθμίσεις'],
] as const;

test('every page fits the screen; navigation works', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  const errors = trackErrors(page);
  const start = nextMonthStart();
  await page.goto('/');
  await restoreDataset(page, testInfo, { soldiers: 24, duties: 8, from: start });
  await generateMonth(page, start);

  const dark = testInfo.project.use.colorScheme === 'dark';
  await expect(page.locator('html')).toHaveClass(dark ? /\bdark\b/ : /^(?!.*\bdark\b)/);

  const overflowing: string[] = [];
  const lowContrast: string[] = [];
  for (const [path, title] of PAGES) {
    const url = path.startsWith('/schedule?') ? `${path}&date=${start}` : path === '/statistics' ? `${path}?from=${start}&to=${start.slice(0, 8)}28` : path;
    await page.goto(url);
    await expect(page.getByRole('heading', { level: 1, name: title, exact: true })).toBeVisible();
    await page.waitForLoadState('networkidle');
    const { scroll, width } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, width: window.innerWidth }));
    if (scroll > width + 1) overflowing.push(`${url}: ${scroll}px > ${width}px`);
    for (const item of await findLowContrast(page)) lowContrast.push(`${url}: ${item}`);
    await page.screenshot({ path: testInfo.outputPath(`${url.replace(/[/?=&]+/g, '_') || 'home'}.png`), fullPage: true });
  }
  expect(overflowing, overflowing.join('\n')).toEqual([]);
  expect(lowContrast, lowContrast.join('\n')).toEqual([]);

  await page.goto('/');
  if ((page.viewportSize()?.width ?? 0) >= 1024) {
    // Desktop: permanent sidebar, no menu button.
    await expect(page.getByRole('button', { name: 'Μενού' })).toBeHidden();
    await page.getByRole('navigation').getByRole('link', { name: 'Στρατιώτες', exact: true }).click();
  } else {
    // Phone/tablet: drawer opens, navigates and closes itself.
    await page.getByRole('button', { name: 'Μενού' }).click();
    await page.getByRole('link', { name: 'Στρατιώτες', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Κλείσιμο' })).toBeHidden();
  }
  await expect(page.getByRole('heading', { level: 1, name: 'Στρατιώτες' })).toBeVisible();

  expectNoErrors(errors);
});

/**
 * Visible text whose colour is too close to the background behind it
 * (WCAG ratio below 3:1, the large-text/UI minimum). Colours are resolved by
 * painting them on a canvas, so oklch and translucent Tailwind colours work.
 * Disabled controls and text drawn inside charts (SVG) are skipped.
 */
async function findLowContrast(page: import('@playwright/test').Page): Promise<string[]> {
  return page.evaluate(() => {
    const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    const rgba = (css: string): [number, number, number, number] => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = '#000';
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      return [d[0], d[1], d[2], d[3] / 255];
    };
    const over = (top: number[], under: number[]) => top.slice(0, 3).map((c, i) => c * top[3] + under[i] * (1 - top[3]));
    const background = (el: Element | null): number[] => {
      const layers: number[][] = [];
      for (let e = el; e; e = e.parentElement) {
        const c = rgba(getComputedStyle(e).backgroundColor);
        if (c[3] > 0) layers.push(c);
        if (c[3] >= 1) break;
      }
      let base = [255, 255, 255];
      for (const layer of layers.reverse()) base = over(layer, base);
      return base;
    };
    const lum = (c: number[]) => {
      const [r, g, b] = c.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const found: string[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const seen = new Set<Element>();
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!el || seen.has(el) || !n.textContent?.trim()) continue;
      seen.add(el);
      if (el.closest('svg, [aria-hidden="true"], :disabled, [aria-disabled="true"], option')) continue;
      const style = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      if (style.visibility === 'hidden' || box.width === 0 || box.height === 0 || Number(style.opacity) === 0) continue;
      const bg = background(el);
      const fg = over(rgba(style.color), bg);
      const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x);
      const ratio = (a + 0.05) / (b + 0.05);
      if (ratio < 3) found.push(`"${n.textContent.trim().slice(0, 40)}" ${ratio.toFixed(2)}:1`);
    }
    return found;
  });
}
