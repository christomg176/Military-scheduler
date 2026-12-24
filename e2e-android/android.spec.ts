import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { connect } from 'node:net';
import { join } from 'node:path';
import { _android as android, expect, test, type AndroidDevice, type Page, type TestInfo } from '@playwright/test';
import { addSoldier, expectNoErrors, openFromMenu, trackErrors } from '../e2e/helpers';

/*
 * The real Android app on an Android emulator (or a phone), with adb:
 *  1. the release APK, as users get it: installs, starts, shows the app,
 *     asks for no permissions, is not a debug build (private files cannot be
 *     read, the WebView cannot be inspected);
 *  2. the debug APK, driven inside its WebView like a user would: soldiers,
 *     a duty, a generated week, the back button, leaving and reopening the
 *     app, the automatic copies on the device, the share sheet for exports,
 *     Android's file picker, restore from a file, and data kept after the app
 *     is killed.
 * `npm run e2e:android`; on GitHub it runs on an emulator (build.yml).
 *
 * The test uninstalls and installs the app, which deletes its data. It
 * therefore refuses to run on a real phone that already has the app.
 */

const PKG = 'local.ypiresies.scheduler';
const ACTIVITY = `${PKG}/.MainActivity`;
const ROOT = join(import.meta.dirname, '..');
const RELEASE = join(ROOT, 'release');
const DEBUG_APK = join(RELEASE, 'SmartMilitaryScheduler-debug.apk');
const SIGNED_APK = join(RELEASE, 'SmartMilitaryScheduler.apk');
const UNSIGNED_APK = join(RELEASE, 'SmartMilitaryScheduler-unsigned.apk');
const VERSION = (JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string }).version;

const SOLDIERS = ['Δοκιμάκης Άλφα', 'Δοκιμάκης Βήτα', 'Δοκιμάκης Γάμμα', 'Δοκιμάκης Δέλτα'];
const DUTY = 'Σκοπιά Δοκιμής';

let device: AndroidDevice | undefined;
let skipReason = '';
let shots = 0;

test.describe.configure({ mode: 'serial' });

const dev = (): AndroidDevice => device!;
const sh = async (command: string): Promise<string> => (await dev().shell(command)).toString().trim();
const installed = async () => (await sh(`pm list packages ${PKG}`)).split(/\r?\n/).includes(`package:${PKG}`);
/**
 * What is in front: the window that has the focus, e.g.
 * "local.ypiresies.scheduler/local.ypiresies.scheduler.MainActivity", or, while
 * no window has it (a freshly booted emulator can stay so for minutes), the
 * activity Android has resumed on top.
 */
const focus = async () =>
  /mCurrentFocus=Window\{\S+ \S+ ([^}\s]+)\}/.exec(await sh('dumpsys window'))?.[1] ??
  /topResumedActivity=ActivityRecord\{\S+ \S+ ([^}\s]+)/.exec(await sh('dumpsys activity activities'))?.[1] ??
  '';
const start = () => sh(`am start -W -n ${ACTIVITY}`);
/**
 * On a slow emulator another app (often the Pixel Launcher) can stop
 * responding, and Android's "isn't responding" dialog then covers our window.
 * Closes such a dialog for another app; fails if it is about this app.
 */
async function closeOtherAppNotResponding(): Promise<void> {
  const hung = /mCurrentFocus=Window\{\S+ \S+ Application Not Responding: ([^}\s]+)\}/.exec(await sh('dumpsys window'))?.[1];
  if (!hung) return;
  if (hung === PKG) throw new Error('The app itself is not responding');
  test.info().annotations.push({ type: 'closed hung app', description: hung });
  // No Back key as a fallback: if the dialog has gone meanwhile, Back would close this app.
  await dev()
    .tap({ pkg: 'android', text: /^(Close app|Wait)$/ }, { timeout: 5_000 })
    .catch(() => undefined);
}
/**
 * Waits for something of this app on screen, closing other apps' "isn't
 * responding" dialogs meanwhile and bringing the app back if Android put
 * another window in front.
 */
async function waitOnScreen(selector: { text: RegExp }, timeout: number): Promise<void> {
  const until = Date.now() + timeout;
  for (;;) {
    await closeOtherAppNotResponding();
    if (!(await focus()).includes(PKG)) await start();
    try {
      await dev().wait({ pkg: PKG, ...selector }, { timeout: 10_000 });
      return;
    } catch (error) {
      if (Date.now() > until) throw error;
    }
  }
}
/**
 * Starts (or brings back) the app and waits until it has the focus. Asks again
 * while it has not: right after an emulator boots Android can drop the first start.
 */
async function openApp(): Promise<void> {
  await start();
  await expect
    .poll(
      async () => {
        await closeOtherAppNotResponding();
        const current = await focus();
        if (!current.includes(PKG)) await start();
        return current;
      },
      { timeout: 90_000, intervals: [2_000, 5_000] },
    )
    .toContain(PKG);
}
const uninstall = async () => {
  if (await installed()) await sh(`pm uninstall ${PKG}`);
};
const shot = async (name: string) => {
  shots += 1;
  await dev().screenshot({ path: test.info().outputPath(`${String(shots).padStart(2, '0')}-${name}.png`) });
};

/** Waits until a window of Android itself (share sheet, file picker) has the focus and is on screen. */
async function expectSystemWindow(window: RegExp, name: string): Promise<void> {
  await expect.poll(focus, { timeout: 30_000 }).toMatch(window);
  const current = await focus();
  test.info().annotations.push({ type: name, description: current });
  await dev().wait({ pkg: current.split('/')[0], clickable: true }, { timeout: 30_000 });
  // Let the window finish drawing for the screenshot (the emulator draws in software).
  await new Promise((r) => setTimeout(r, 1500));
  await shot(name);
}

/**
 * Debug builds log every answer from Android to the page's console, also the
 * expected "Share canceled" when the share sheet is closed without choosing
 * (the app handles it; release builds do not log). Everything else counts.
 */
const appErrors = (errors: string[]) => errors.filter((e) => e !== 'console: {message: Share canceled}');

/** Starts the app and returns the page inside its WebView (debug builds only). */
async function launch(): Promise<Page> {
  await openApp();
  const webview = await dev().webView({ pkg: PKG }, { timeout: 90_000 });
  return webview.page();
}

function trackOutside(page: Page): string[] {
  const outside: string[] = [];
  page.on('request', (r) => {
    if (!/^(https:\/\/localhost\/|blob:|data:)/.test(r.url())) outside.push(r.url());
  });
  return outside;
}

function nextMonday(): string {
  const d = new Date();
  d.setDate(d.getDate() + (((8 - d.getDay()) % 7) || 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Signs the unsigned release APK with a throwaway key, as CI has no signing key. */
function signForTest(unsigned: string): string {
  const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT ?? '';
  const versions = readdirSync(join(sdk, 'build-tools')).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const tools = join(sdk, 'build-tools', versions.at(-1)!);
  const dir = mkdtempSync(join(tmpdir(), 'ms-apk-'));
  const key = join(dir, 'test.jks');
  execFileSync('keytool', ['-genkeypair', '-keystore', key, '-storetype', 'PKCS12', '-storepass', 'testtest', '-keypass', 'testtest', '-alias', 'test', '-keyalg', 'RSA', '-keysize', '2048', '-validity', '1', '-dname', 'CN=Test'], { stdio: 'ignore' });
  execFileSync(join(tools, 'zipalign'), ['-p', '-f', '4', unsigned, join(dir, 'aligned.apk')]);
  execFileSync(join(tools, 'apksigner'), ['sign', '--ks', key, '--ks-pass', 'pass:testtest', '--out', join(dir, 'signed.apk'), join(dir, 'aligned.apk')]);
  return join(dir, 'signed.apk');
}

// eslint-disable-next-line no-empty-pattern
test.beforeAll(async ({}, testInfo) => {
  // Without a running adb server Playwright's connection error escapes a try, so check first.
  const adb = await new Promise<boolean>((resolve) => {
    const socket = connect(5037, '127.0.0.1');
    const done = (up: boolean) => {
      socket.destroy();
      resolve(up);
    };
    socket.once('connect', () => done(true)).once('error', () => done(false));
    socket.setTimeout(2_000, () => done(false));
  });
  if (adb) {
    try {
      [device] = await android.devices();
    } catch {
      // adb answered but listed nothing usable
    }
  }
  if (!device) {
    skipReason = 'No Android device or emulator connected (adb devices).';
    return;
  }
  device.setDefaultTimeout(30_000);
  const emulator = device.serial().startsWith('emulator-') || (await sh('getprop ro.kernel.qemu')) === '1';
  if (!emulator && (await installed())) {
    skipReason = `${PKG} is installed on ${device.model()}: the test would uninstall it and delete its data.`;
    return;
  }
  // A freshly booted emulator is still settling: wait until it has finished
  // booting and something is in front, waking and unlocking the screen and
  // going to the home screen meanwhile.
  try {
    await expect.poll(() => sh('getprop sys.boot_completed'), { timeout: 180_000 }).toBe('1');
    const ready = async () => {
      await sh('input keyevent KEYCODE_WAKEUP');
      await sh('wm dismiss-keyguard');
      const current = await focus();
      if (!current) await sh('input keyevent KEYCODE_HOME');
      return current;
    };
    await expect.poll(ready, { timeout: 180_000, intervals: [2_000, 5_000] }).not.toBe('');
  } catch (error) {
    await saveState(testInfo, 'setup');
    throw error;
  }
  await sh('logcat -b all -c');
});

/** Keeps what was on the screen and what Android was doing (the CI uploads test-results/android). */
async function saveState(testInfo: TestInfo, name: string): Promise<void> {
  await dev().screenshot({ path: testInfo.outputPath(`${name}-failure.png`) }).catch(() => undefined);
  const windows = await sh('dumpsys window').catch((e: unknown) => String(e));
  const activities = await sh('dumpsys activity activities').catch((e: unknown) => String(e));
  const lines = `${windows}\n${activities}`.split(/\r?\n/).filter((l) => /mCurrentFocus|mFocusedApp|mFocusedWindow|ResumedActivity|mWakefulness|mDreamingLockscreen/.test(l));
  const log = await sh('logcat -d -t 400').catch((e: unknown) => String(e));
  writeFileSync(testInfo.outputPath(`${name}-android-state.txt`), [...lines, '', log].join('\n'));
}

/** When a test fails, keep what was on the screen and what Android was doing. */
// Playwright needs the fixtures argument written as an object pattern, even when unused.
// eslint-disable-next-line no-empty-pattern
test.afterEach(async ({}, testInfo) => {
  if (!device || skipReason || testInfo.status === testInfo.expectedStatus) return;
  await saveState(testInfo, 'test');
});

test.afterAll(async () => {
  if (device && !skipReason) await uninstall();
  await device?.close();
});

test('release APK: installs, starts, shows the app, no permissions, not a debug build', async () => {
  test.skip(!!skipReason, skipReason);
  const apk = existsSync(SIGNED_APK) ? SIGNED_APK : signForTest(UNSIGNED_APK);
  await uninstall();
  await dev().installApk(apk);
  const info = await sh(`dumpsys package ${PKG}`);
  expect(info).toContain(`versionName=${VERSION}`);
  expect(info).not.toContain('android.permission.INTERNET');

  await openApp();
  // The page itself, read through Android's accessibility tree (no debugging in release builds).
  await waitOnScreen({ text: /Αρχική/ }, 90_000);
  await shot('release-home');
  const pid = await sh(`pidof ${PKG}`);
  expect(pid).toMatch(/^\d+/);
  // Not a debug build: Android does not let anyone read the app's private files.
  expect(info).not.toMatch(/flags=\[[^\]]*\bDEBUGGABLE\b/);
  expect(await sh(`run-as ${PKG} id 2>&1`)).toMatch(/not debuggable/i);
  // Its WebView cannot be inspected. (Developer builds of Android, such as the
  // emulator images, allow inspecting every WebView, so only on normal builds.)
  if ((await sh('getprop ro.build.type')) === 'user') expect(await sh('cat /proc/net/unix')).not.toContain(`webview_devtools_remote_${pid}`);
  expect(await sh('logcat -b crash -d')).not.toContain(PKG);
  await uninstall();
});

test('debug APK in its WebView: schedule, back button, background, copies, share sheet, file picker, restore, data kept', async () => {
  test.skip(!!skipReason, skipReason);
  test.skip(!existsSync(DEBUG_APK), 'Run `npm run build:android:debug` first');
  await uninstall();
  await dev().installApk(DEBUG_APK);
  let page = await launch();
  let errors = trackErrors(page);
  let outside = trackOutside(page);

  await expect(page.getByRole('heading', { level: 1, name: 'Αρχική' })).toBeVisible({ timeout: 60_000 });
  expect(page.url()).toBe('https://localhost/');
  expect(await page.evaluate(() => navigator.serviceWorker?.getRegistrations().then((r) => r.length) ?? 0)).toBe(0);
  await shot('home');

  await openFromMenu(page, 'Ρυθμίσεις');
  await expect(page.getByRole('heading', { name: 'Εφαρμογή Android' })).toBeVisible();

  // Soldiers, a duty and a generated week, as on a phone.
  await openFromMenu(page, 'Στρατιώτες');
  for (const name of SOLDIERS) await addSoldier(page, name);
  await shot('soldiers');
  await openFromMenu(page, 'Υπηρεσίες');
  await page.getByRole('button', { name: /ΝΕΑ ΥΠΗΡΕΣΙΑ/ }).click();
  const dutyDialog = page.getByRole('dialog');
  await dutyDialog.getByLabel(/Όνομα υπηρεσίας/).fill(DUTY);
  await dutyDialog.getByLabel('Κατηγορία', { exact: true }).fill('Φρουρά');
  await dutyDialog.getByLabel('Ώρα έναρξης', { exact: true }).fill('08:00');
  await dutyDialog.getByLabel('Ώρα λήξης', { exact: true }).fill('20:00');
  await dutyDialog.getByRole('button', { name: 'Αποθήκευση' }).click();
  await expect(dutyDialog).toBeHidden();

  await openFromMenu(page, 'Νέο πρόγραμμα');
  await page.getByLabel(/^Έναρξη/).fill(nextMonday());
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: /Επόμενο/ }).click();
  await page.getByRole('button', { name: /Δημιουργία προγράμματος/ }).click();
  await expect(page.getByRole('heading', { name: 'Προεπισκόπηση προγράμματος' })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText('Κάλυψη θέσεων').locator('xpath=preceding-sibling::*[1]')).toHaveText('7/7');
  await page.getByRole('button', { name: /Αποθήκευση προγράμματος/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Πρόγραμμα' })).toBeVisible();
  await shot('schedule');

  // Export: Android's share sheet opens with the Excel file; Back closes it.
  await page.getByRole('link', { name: 'Εξαγωγή', exact: true }).click();
  await expect(page.getByText(/7 αναθέσεις στην περίοδο/)).toBeVisible();
  await page.getByRole('button', { name: /Λήψη Excel/ }).click();
  await expectSystemWindow(/chooser|intentresolver/i, 'share-sheet');
  expect(await sh(`run-as ${PKG} ls cache/exports`)).toMatch(/\.xlsx/);
  await dev().input.press('Back');
  await expect.poll(focus).toContain(PKG);

  // Back button: closes the menu first, then goes to the previous page.
  await openFromMenu(page, 'Στρατιώτες');
  await page.getByRole('button', { name: 'Μενού' }).click();
  await expect(page.locator('[data-drawer]')).toBeVisible();
  await dev().input.press('Back');
  await expect(page.locator('[data-drawer]')).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name: 'Στρατιώτες' })).toBeVisible();
  await dev().input.press('Back');
  await expect(page.getByRole('heading', { level: 1, name: 'Εξαγωγή' })).toBeVisible();

  // On the home page Back leaves the app running in the background; opening it again resumes it.
  await openFromMenu(page, 'Αρχική');
  await dev().input.press('Back');
  await expect.poll(focus).not.toContain(PKG);
  expect(await sh(`pidof ${PKG}`)).toMatch(/^\d+/);
  await shot('in-background');
  await openApp();
  await expect(page.getByRole('heading', { level: 1, name: 'Αρχική' })).toBeVisible();

  // Leaving the app wrote an automatic copy with all the data into the app's private storage.
  await expect.poll(async () => sh(`run-as ${PKG} ls files/auto-backup`), { timeout: 30_000 }).toMatch(/\d{4}-\d{2}-\d{2}\.json/);
  const copyName = /\d{4}-\d{2}-\d{2}\.json/.exec(await sh(`run-as ${PKG} ls files/auto-backup`))![0];
  const copyText = await sh(`run-as ${PKG} cat files/auto-backup/${copyName}`);
  const copy = JSON.parse(copyText) as { data: { soldiers: { fullName?: string; name?: string }[]; assignments: unknown[] } };
  expect(copy.data.soldiers).toHaveLength(SOLDIERS.length);
  expect(copy.data.assignments).toHaveLength(7);
  await openFromMenu(page, 'Ρυθμίσεις');
  const auto = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Αυτόματα αντίγραφα στη συσκευή' }) });
  await expect(auto.getByText(/4 στρατιώτες · \d+ υπηρεσίες · 7 αναθέσεις/)).toBeVisible();
  await shot('auto-copies');

  // Import: the button opens Android's own file picker; Back cancels it.
  await openFromMenu(page, 'Εισαγωγή από Excel');
  await page.getByRole('button', { name: 'Επιλογή αρχείου' }).click();
  await expectSystemWindow(/documentsui/i, 'file-picker');
  await dev().input.press('Back');
  await expect.poll(focus).toContain(PKG);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

  // Restore from a backup file (the device's own copy): a soldier added afterwards disappears.
  await openFromMenu(page, 'Στρατιώτες');
  await addSoldier(page, 'Προσωρινός Δοκιμής');
  await openFromMenu(page, 'Ρυθμίσεις');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Επαναφορά από αντίγραφο' }).click()]);
  await chooser.setFiles({ name: copyName, mimeType: 'application/json', buffer: Buffer.from(copyText) });
  const confirm = page.getByRole('dialog', { name: 'Επαναφορά δεδομένων' });
  await confirm.getByRole('button', { name: 'Επαναφορά από αντίγραφο' }).click();
  await expect(page.getByText('Η επαναφορά ολοκληρώθηκε.')).toBeVisible();
  await openFromMenu(page, 'Στρατιώτες');
  await expect(page.getByRole('link', { name: 'Προσωρινός Δοκιμής', exact: true })).toHaveCount(0);
  for (const name of SOLDIERS) await expect(page.getByRole('link', { name, exact: true })).toBeVisible();
  expect(outside).toEqual([]);
  expectNoErrors(appErrors(errors));

  // Killed and started again: everything is still there.
  const next = dev().waitForEvent('webview', { predicate: (w) => w.pkg() === PKG, timeout: 90_000 });
  await sh(`am force-stop ${PKG}`);
  await openApp();
  page = await (await next).page();
  errors = trackErrors(page);
  outside = trackOutside(page);
  await expect(page.getByRole('heading', { level: 1, name: 'Αρχική' })).toBeVisible({ timeout: 60_000 });
  await openFromMenu(page, 'Στρατιώτες');
  for (const name of SOLDIERS) await expect(page.getByRole('link', { name, exact: true })).toBeVisible();
  await shot('after-restart');

  expect(outside).toEqual([]);
  expectNoErrors(appErrors(errors));
  expect(await sh('logcat -b crash -d')).not.toContain(PKG);
});
