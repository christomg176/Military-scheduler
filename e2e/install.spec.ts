import { chromium, expect, test } from '@playwright/test';
import { expectNoErrors, trackErrors } from './helpers';

/*
 * Chrome's own install dialog cannot be shown to an automated browser, so
 * these tests check everything around it:
 *  1. In a real (non-private) Chromium profile, Chrome finds nothing missing
 *     for installation, and sends its install offer, which brings up the
 *     app's «Εγκατάσταση εφαρμογής» button.
 *  2. That button, given the offer, opens the browser dialog and reacts to
 *     the user's answer.
 */
test('Chrome considers the app installable and offers it; the install button appears', async ({ baseURL }, testInfo) => {
  // The full Chromium build: the headless shell answers "installable" for any page.
  const context = await chromium.launchPersistentContext(testInfo.outputPath('profile'), { channel: 'chromium', baseURL });
  try {
    const page = context.pages()[0] ?? (await context.newPage());
    const errors = trackErrors(page);
    const cdp = await context.newCDPSession(page);
    const installability = async () => (await cdp.send('Page.getInstallabilityErrors')).installabilityErrors.map((e) => e.errorId);

    // Control: a plain page is reported as not installable, so the check below can fail.
    await page.goto('data:text/html,<h1>x</h1>');
    expect(await installability()).toContain('manifest-parsing-or-network-error');

    await page.addInitScript(() => addEventListener('beforeinstallprompt', () => ((window as unknown as { offered: boolean }).offered = true)));
    await page.goto('/');
    await expect(page.getByText('Η εφαρμογή είναι έτοιμη να λειτουργεί και χωρίς σύνδεση.')).toBeVisible({ timeout: 30_000 });
    await page.reload();
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

    expect((await cdp.send('Page.getAppManifest')).errors).toEqual([]);
    expect(await installability()).toEqual([]);

    // Every manifest icon is a PNG of the declared size.
    const icons = await page.evaluate(async () => {
      const m = (await (await fetch('/manifest.webmanifest')).json()) as { icons: { src: string; sizes: string; purpose?: string }[] };
      return Promise.all(
        m.icons.map(async (icon) => {
          const res = await fetch(new URL(icon.src, location.origin));
          const bitmap = await createImageBitmap(await res.blob());
          return { ...icon, type: res.headers.get('content-type'), actual: `${bitmap.width}x${bitmap.height}` };
        }),
      );
    });
    expect(icons.map((i) => i.purpose ?? 'any').sort()).toEqual(['any', 'any', 'maskable']);
    for (const icon of icons) {
      expect(icon.type).toBe('image/png');
      expect(icon.actual).toBe(icon.sizes);
    }

    // Chrome's real offer arrives and the sidebar shows the install button.
    await expect.poll(() => page.evaluate(() => !!(window as unknown as { offered?: boolean }).offered), { timeout: 15_000 }).toBe(true);
    await expect(page.getByRole('complementary').getByRole('button', { name: 'Εγκατάσταση εφαρμογής' })).toBeVisible();
    expectNoErrors(errors);
  } finally {
    await context.close();
  }
});

test('the install button opens the browser dialog and follows the answer', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Αρχική' })).toBeVisible();

  // No offer (a private window never gets one) → no button, never a dead one.
  const sidebar = page.getByRole('complementary');
  const install = sidebar.getByRole('button', { name: 'Εγκατάσταση εφαρμογής' });
  await expect(install).toBeHidden();

  // Chrome's offer arrives → the button appears and opens the browser's dialog.
  const offer = (outcome: 'accepted' | 'dismissed') =>
    page.evaluate((outcome) => {
      const e = new Event('beforeinstallprompt', { cancelable: true }) as Event & Record<string, unknown>;
      e.prompt = async () => {
        (window as unknown as { prompted: number }).prompted = ((window as unknown as { prompted?: number }).prompted ?? 0) + 1;
      };
      e.userChoice = Promise.resolve({ outcome });
      dispatchEvent(e);
      return e.defaultPrevented;
    }, outcome);

  // The app keeps the offer for its own button instead of Chrome's mini-bar.
  expect(await offer('dismissed')).toBe(true);
  await install.click();
  await expect(install).toBeHidden(); // an offer can be used only once
  expect(await page.evaluate(() => (window as unknown as { prompted: number }).prompted)).toBe(1);
  await expect(page.getByText('Η εφαρμογή εγκαταστάθηκε.')).toBeHidden();

  await offer('accepted');
  await install.click();
  await expect(page.getByText('Η εφαρμογή εγκαταστάθηκε.')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { prompted: number }).prompted)).toBe(2);

  // After installing, Chrome fires appinstalled: any pending offer is dropped.
  await offer('accepted');
  await expect(install).toBeVisible();
  await page.evaluate(() => dispatchEvent(new Event('appinstalled')));
  await expect(install).toBeHidden();

  expectNoErrors(errors);
});
