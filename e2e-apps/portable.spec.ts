import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron, expect, test, type ElectronApplication } from '@playwright/test';
import { addSoldier, expectNoErrors, openFromMenu, trackErrors } from '../e2e/helpers';
import type { DesktopInfo } from '../src/platform/windows/bridge';

/*
 * The portable .exe, copied to a folder of its own as a user would (e.g. a
 * USB stick). It unpacks itself to %TEMP% and starts the real program with
 * PORTABLE_EXECUTABLE_DIR set; the program then keeps its data in
 * SmartMilitaryScheduler-data next to the .exe.
 */

const VERSION = (JSON.parse(readFileSync(join(import.meta.dirname, '..', 'package.json'), 'utf8')) as { version: string }).version;
const RELEASE = join(import.meta.dirname, '..', 'release');
const PORTABLE = join(RELEASE, 'SmartMilitaryScheduler-Portable.exe');
const UNPACKED = join(RELEASE, 'win-unpacked', 'Ypiresies.exe');

function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });
}

/** One Chrome DevTools Protocol call over a WebSocket (Node's built-in client). */
function cdp<T>(wsUrl: string, method: string, params: object = {}): Promise<T> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    ws.onerror = () => reject(new Error(`CDP ${method} failed`));
    ws.onopen = () => ws.send(JSON.stringify({ id: 1, method, params }));
    ws.onmessage = (m) => {
      const msg = JSON.parse(String(m.data));
      if (msg.id !== 1) return;
      ws.close();
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result as T);
    };
  });
}

const env = () => Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined && !e[0].startsWith('MS_TEST_')));

test('portable .exe from its own folder: starts, keeps its data next to itself', async () => {
  test.skip(!existsSync(PORTABLE), 'Run `npm run build:windows` first');
  test.setTimeout(240_000);
  const folder = await mkdtemp(join(tmpdir(), 'ms-usb-'));
  const exe = join(folder, 'SmartMilitaryScheduler-Portable.exe');
  await copyFile(PORTABLE, exe);
  const port = await freePort();
  const proc = spawn(exe, [`--remote-debugging-port=${port}`], { env: env(), stdio: 'ignore' });
  try {
    // It unpacks ~250 MB first: allow time.
    type Target = { type: string; url: string; webSocketDebuggerUrl: string };
    let page: Target | undefined;
    const findPage = async () => {
      const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json() as Promise<Target[]>, () => []);
      page = targets.find((t) => t.type === 'page' && t.url === 'app://local/');
      return !!page;
    };
    await expect.poll(findPage, { timeout: 150_000, intervals: [1000] }).toBe(true);
    // Right after the first start of a new .exe the page can still be replaced
    // (and the antivirus may be scanning): retry, finding the page again each time.
    const evaluate = async <T,>(expression: string): Promise<T> => {
      for (let attempt = 1; ; attempt++) {
        try {
          return (await cdp<{ result: { value: T } }>(page!.webSocketDebuggerUrl, 'Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value;
        } catch (error) {
          if (attempt === 5) throw error;
          await new Promise((r) => setTimeout(r, 2000));
          await findPage();
        }
      }
    };
    await expect.poll(() => evaluate<string>("document.querySelector('h1')?.textContent ?? ''"), { timeout: 30_000 }).toBe('Αρχική');
    const info = await evaluate<DesktopInfo>('window.desktop.info()');
    expect(info).toMatchObject({ version: VERSION, portable: true, store: false, dataDir: join(folder, 'SmartMilitaryScheduler-data') });
    await expect.poll(async () => (existsSync(info.dataDir) ? await readdir(info.dataDir) : []), { timeout: 30_000 }).toContain('IndexedDB');

    // Closed like the window's close button: the .exe cleans up its unpacked copy and exits.
    const { webSocketDebuggerUrl } = (await fetch(`http://127.0.0.1:${port}/json/version`).then((r) => r.json())) as { webSocketDebuggerUrl: string };
    const exited = new Promise((r) => proc.once('exit', r));
    await cdp(webSocketDebuggerUrl, 'Browser.close').catch(() => undefined);
    await Promise.race([exited, new Promise((r) => setTimeout(r, 30_000))]);
    expect(proc.exitCode).not.toBeNull();
  } finally {
    if (proc.exitCode === null) spawn('taskkill', ['/PID', String(proc.pid), '/T', '/F']);
    await new Promise((r) => setTimeout(r, 2000));
    await rm(folder, { recursive: true, force: true }).catch(() => {});
  }
});

test('portable mode: data next to the .exe survives closing and opening again', async () => {
  test.skip(!existsSync(UNPACKED), 'Run `npm run build:windows` first');
  const folder = await mkdtemp(join(tmpdir(), 'ms-usb-'));
  const dataDir = join(folder, 'SmartMilitaryScheduler-data');
  // What the portable .exe does: run the program with PORTABLE_EXECUTABLE_DIR set to its folder.
  const open = async () => {
    const app = await electron.launch({ executablePath: UNPACKED, env: { ...env(), PORTABLE_EXECUTABLE_DIR: folder } });
    const page = await app.firstWindow();
    return { app, page, errors: trackErrors(page) };
  };
  let app: ElectronApplication | undefined;
  try {
    const first = await open();
    app = first.app;
    await openFromMenu(first.page, 'Ρυθμίσεις');
    await expect(first.page.getByRole('heading', { name: 'Εφαρμογή Windows (φορητή)' })).toBeVisible();
    await expect(first.page.getByTestId('data-dir')).toHaveText(dataDir);
    await expect(first.page.getByText(/SmartMilitaryScheduler-data δίπλα στο αρχείο \.exe/)).toBeVisible();
    await openFromMenu(first.page, 'Στρατιώτες');
    await addSoldier(first.page, 'Φορητός Δοκιμαστικός');
    expectNoErrors(first.errors);
    await app.close();
    expect(await readdir(dataDir)).toContain('IndexedDB');

    const second = await open();
    app = second.app;
    await openFromMenu(second.page, 'Στρατιώτες');
    await expect(second.page.getByRole('link', { name: 'Φορητός Δοκιμαστικός', exact: true })).toBeVisible();
    expectNoErrors(second.errors);
  } finally {
    await app?.close().catch(() => {});
    await rm(folder, { recursive: true, force: true }).catch(() => {});
  }
});
