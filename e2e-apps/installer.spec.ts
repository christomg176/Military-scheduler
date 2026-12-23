import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { _electron as electron, expect, test } from '@playwright/test';
import { addSoldier, expectNoErrors, openFromMenu, trackErrors } from '../e2e/helpers';

/*
 * The real installer, end to end, as a user upgrades:
 *   install an older version → add data → install the new version over it →
 *   the data is still there, shortcuts and the Windows "Apps" entry are right →
 *   uninstall → the program and shortcuts are gone, the data is kept.
 *
 * It uses the real data folder (%APPDATA%\SmartMilitaryScheduler), so it runs
 * only on a computer where that folder does not exist yet, and removes
 * everything it created at the end.
 */

const ROOT = join(import.meta.dirname, '..');
const VERSION = (JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string }).version;
const NEW_SETUP = join(ROOT, 'release', 'SmartMilitaryScheduler-Setup.exe');
const OLD_DIR = join(ROOT, 'release', 'upgrade-test');
const OLD_SETUP = join(OLD_DIR, 'SmartMilitaryScheduler-Setup.exe');
const DATA = join(process.env.APPDATA ?? '', 'SmartMilitaryScheduler');
const NAME = 'Πρόγραμμα Υπηρεσιών';

function ps(command: string): string {
  const r = spawnSync('powershell', ['-NoProfile', '-Command', `[Console]::OutputEncoding=[Text.Encoding]::UTF8; ${command}`], { encoding: 'utf8' });
  return r.stdout.trim();
}

const desktopDir = () => ps("[Environment]::GetFolderPath('Desktop')");
const startMenuShortcut = () => join(process.env.APPDATA ?? '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', `${NAME}.lnk`);
/** The Windows "Apps" entry of this program (found by its .exe; the name carries the version): "version|exe". */
const uninstallEntry = () =>
  ps(`Get-ChildItem HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall | ForEach-Object { Get-ItemProperty $_.PSPath } | Where-Object { $_.DisplayIcon -like '*\\Ypiresies.exe*' } | ForEach-Object { "$($_.DisplayVersion)|$($_.DisplayIcon -replace ',0$','')" }`);

/** Safety net: removes whatever an install into `dir` left behind (Apps entry, install key, shortcuts). */
function removeLeftovers(dir: string) {
  const tag = basename(dir);
  ps(`
    Get-ChildItem HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall | Where-Object { (Get-ItemProperty $_.PSPath).DisplayIcon -like '*${tag}*' } | Remove-Item -Recurse -Confirm:$false
    Get-ChildItem HKCU:\\Software | Where-Object { (Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue).InstallLocation -like '*${tag}*' } | Remove-Item -Recurse -Confirm:$false
    $sh = New-Object -ComObject WScript.Shell
    @([Environment]::GetFolderPath('Desktop'), "$env:APPDATA\\Microsoft\\Windows\\Start Menu\\Programs") | ForEach-Object { Get-ChildItem $_ -Filter *.lnk } | Where-Object { $sh.CreateShortcut($_.FullName).TargetPath -like '*${tag}*' } | Remove-Item -Confirm:$false
  `);
}

/** Runs an installer silently: its exit code, or why Windows could not start it (e.g. an antivirus holding the new file). */
function runSetup(setup: string, args: string[]): number | string {
  const r = spawnSync(setup, args);
  return r.error ? `${r.error.message} (${setup})` : (r.status ?? `ended by ${r.signal}`);
}

async function openInstalled(exe: string) {
  const env = Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined && e[0] !== 'MS_TEST_USER_DATA'));
  const app = await electron.launch({ executablePath: exe, env });
  const page = await app.firstWindow();
  return { app, page, errors: trackErrors(page) };
}

test('installer: upgrade keeps the data; uninstall removes the program but keeps the data', async () => {
  test.skip(!existsSync(NEW_SETUP), 'Run `npm run build:windows` first');
  test.skip(existsSync(DATA), `${DATA} exists (the app is in use on this computer): not touching it`);
  test.skip(!!uninstallEntry(), 'The app is installed on this computer: not touching it');
  test.setTimeout(600_000);

  // An older version of the same program (same app id), built once.
  if (!existsSync(OLD_SETUP)) {
    const r = spawnSync(process.execPath, [join(ROOT, 'node_modules', 'electron-builder', 'cli.js'), '--win', 'nsis', '--publish', 'never', '-c.extraMetadata.version=0.9.0', `-c.directories.output=${OLD_DIR}`], { cwd: ROOT, stdio: 'inherit' });
    expect(r.status).toBe(0);
  }

  const target = await mkdtemp(join(tmpdir(), 'ms-install-'));
  const exe = join(target, 'Ypiresies.exe');
  const desktopShortcut = join(desktopDir(), `${NAME}.lnk`);
  try {
    // 1. Install 0.9.0 silently into a folder of the test's choice.
    expect(runSetup(OLD_SETUP, ['/S', `/D=${target}`])).toBe(0);
    expect(existsSync(exe)).toBe(true);
    expect(uninstallEntry()).toBe(`0.9.0|${exe}`);

    const old = await openInstalled(exe);
    await openFromMenu(old.page, 'Ρυθμίσεις');
    await expect(old.page.getByTestId('data-dir')).toHaveText(DATA);
    await expect(old.page.locator('dd').filter({ hasText: /^0\.9\.0$/ })).toBeVisible();
    await openFromMenu(old.page, 'Στρατιώτες');
    await addSoldier(old.page, 'Πριν την Ενημέρωση');
    expectNoErrors(old.errors);
    await old.app.close();

    // 2. Install the current version over it, the way a user runs the new installer.
    expect(runSetup(NEW_SETUP, ['/S'])).toBe(0);
    expect(uninstallEntry()).toBe(`${VERSION}|${exe}`);
    expect(existsSync(desktopShortcut)).toBe(true);
    expect(existsSync(startMenuShortcut())).toBe(true);

    const upgraded = await openInstalled(exe);
    await openFromMenu(upgraded.page, 'Ρυθμίσεις');
    await expect(upgraded.page.locator('dd').filter({ hasText: new RegExp(`^${VERSION.replaceAll('.', '\\.')}$`) }).first()).toBeVisible();
    await openFromMenu(upgraded.page, 'Στρατιώτες');
    await expect(upgraded.page.getByRole('link', { name: 'Πριν την Ενημέρωση', exact: true })).toBeVisible();
    expectNoErrors(upgraded.errors);
    await upgraded.app.close();

    // 3. Uninstall silently: program, shortcuts and the Apps entry go; the data stays.
    const uninstaller = join(target, 'Uninstall Ypiresies.exe');
    expect(existsSync(uninstaller)).toBe(true);
    spawnSync(uninstaller, ['/S']);
    await expect.poll(() => existsSync(exe), { timeout: 120_000 }).toBe(false);
    await expect.poll(() => uninstallEntry(), { timeout: 30_000 }).toBe('');
    expect(existsSync(desktopShortcut)).toBe(false);
    expect(existsSync(startMenuShortcut())).toBe(false);
    expect(existsSync(join(DATA, 'IndexedDB'))).toBe(true);
  } finally {
    // Leave the computer as it was.
    const left = join(target, 'Uninstall Ypiresies.exe');
    if (existsSync(left)) {
      spawnSync(left, ['/S']);
      await expect.poll(() => existsSync(exe), { timeout: 120_000 }).toBe(false).catch(() => {});
    }
    removeLeftovers(target);
    await rm(target, { recursive: true, force: true }).catch(() => {});
    await rm(DATA, { recursive: true, force: true }).catch(() => {});
  }
});
