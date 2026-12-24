/*
 * Windows app: an Electron window around the same app, built with
 * `vite build --mode windows` into dist-windows/.
 *
 * - The files are served from inside the program on the private `app://`
 *   scheme, so routes, IndexedDB and module scripts behave as on a website,
 *   and the data stays in the user's profile across restarts and updates.
 * - No network: every request that is not the app itself is cancelled. No
 *   telemetry, no spell-check downloads. The only exception is the optional
 *   update check (updates.cjs), which is off unless the user turns it on.
 * - Downloads (Excel, PDF, backups) open the Windows "Save as" dialog.
 * - The page runs sandboxed without Node.js; preload.cjs gives it four
 *   functions, and every call is checked to come from the app's own page.
 * - The portable .exe keeps its data in a folder next to itself.
 */
const { app, BrowserWindow, Menu, ipcMain, protocol, session, shell } = require('electron');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const updates = require('./updates.cjs');
const store = require('./store.cjs');

const SCHEME = 'app';
const ORIGIN = `${SCHEME}://local`;
const APP_ROOT = path.join(__dirname, '..');
const ROOT = path.join(APP_ROOT, 'dist-windows');
// Tests use their own profile and save downloads without asking.
const TEST_DOWNLOAD_DIR = process.env.MS_TEST_DOWNLOAD_DIR;

/** The portable .exe (electron-builder sets PORTABLE_EXECUTABLE_DIR): data beside it, so it travels on a USB stick. */
function portableDataDir() {
  const dir = process.env.PORTABLE_EXECUTABLE_DIR;
  if (!dir) return null;
  const data = path.join(dir, 'SmartMilitaryScheduler-data');
  try {
    fs.mkdirSync(data, { recursive: true });
    fs.accessSync(data, fs.constants.W_OK);
    return data;
  } catch {
    // Read-only location (e.g. a CD or a protected folder): use the normal profile instead.
    return null;
  }
}

const PORTABLE = !!process.env.PORTABLE_EXECUTABLE_DIR;
/** Installed from the Microsoft Store (MSIX package): the Store updates it. */
const STORE = process.windowsStore === true;
const portableData = portableDataDir();
// The data folder, fixed here so that no rename of the project or product can
// ever make an updated copy look for its data elsewhere: %APPDATA%\SmartMilitaryScheduler.
const DATA_FOLDER = 'SmartMilitaryScheduler';
if (process.env.MS_TEST_USER_DATA) app.setPath('userData', process.env.MS_TEST_USER_DATA);
else if (portableData) app.setPath('userData', portableData);
else app.setPath('userData', path.join(app.getPath('appData'), DATA_FOLDER));

protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

app.commandLine.appendSwitch('lang', 'el');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
};

/**
 * Only the app's own files may load or be fetched. The one inline script in
 * index.html (applies the theme before first paint) is allowed by its hash,
 * computed as the browser does (line endings normalised to \n).
 */
function contentSecurityPolicy() {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const hashes = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(
    (m) => `'sha256-${crypto.createHash('sha256').update(m[1].replace(/\r\n?/g, '\n')).digest('base64')}'`,
  );
  return [
    "default-src 'self'",
    `script-src 'self' ${hashes.join(' ')}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self' data: blob:",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
}

/** A file inside dist-windows for an app:// URL; unknown routes get index.html (client-side routing). */
function fileFor(url) {
  const { pathname } = new URL(url);
  const file = path.normalize(path.join(ROOT, decodeURIComponent(pathname)));
  if (file !== ROOT && !file.startsWith(ROOT + path.sep)) return null;
  if (fs.existsSync(file) && fs.statSync(file).isFile()) return file;
  return path.extname(pathname) ? null : path.join(ROOT, 'index.html');
}

/** Calls from the page are answered only for the app's own page. */
function handle(channel, fn) {
  ipcMain.handle(channel, (event, ...args) => {
    const url = event.senderFrame?.url ?? '';
    if (!url.startsWith(`${ORIGIN}/`)) throw new Error('Not allowed');
    return fn(...args);
  });
}

/** Where the data really is: in a Store install, inside the package's own folder. */
function dataLocation(userData) {
  if (!STORE) return userData;
  return store.storeDataDir({ execPath: process.execPath, appData: app.getPath('appData'), localAppData: process.env.LOCALAPPDATA, userData });
}

function registerBridge() {
  // Store installs get their updates from the Store: no notices of our own.
  const feed = STORE ? null : updates.feedUrl(APP_ROOT);
  const userData = app.getPath('userData');
  let lastFound = null;
  // A separate session: the app's own session blocks every outside request.
  const updateSession = session.fromPartition('update-check', { cache: false });
  updateSession.setPermissionRequestHandler((_c, _p, callback) => callback(false));

  handle('app:info', () => ({
    version: app.getVersion(),
    portable: PORTABLE,
    store: STORE,
    dataDir: dataLocation(userData),
    updates: { configured: !!feed, enabled: !!feed && updates.loadEnabled(userData) },
  }));
  handle('updates:set', (on) => {
    if (!feed) return false;
    updates.saveEnabled(userData, on === true);
    return on === true;
  });
  handle('updates:check', async () => {
    if (!feed || !updates.loadEnabled(userData)) return { status: 'off' };
    const result = await updates.check((url, init) => updateSession.fetch(url, init), feed, app.getVersion());
    lastFound = result.status === 'available' ? result.url : null;
    const { url: _url, ...forPage } = result;
    return forPage;
  });
  handle('updates:open', async () => {
    // Only the link the program itself found in the feed, never one from the page.
    if (!lastFound) return false;
    await shell.openExternal(lastFound);
    return true;
  });
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1366,
    height: 860,
    minWidth: 360,
    minHeight: 480,
    show: false,
    title: 'Πρόγραμμα Υπηρεσιών',
    icon: path.join(ROOT, 'pwa-512x512.png'),
    backgroundColor: '#f8fafc',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });
  win.once('ready-to-show', () => win.show());
  // Stay inside the app: no new windows, no navigating elsewhere.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(`${ORIGIN}/`)) event.preventDefault();
  });
  win.loadURL(`${ORIGIN}/`);
  return win;
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const [win] = BrowserWindow.getAllWindows();
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);

    const csp = contentSecurityPolicy();
    protocol.handle(SCHEME, async (request) => {
      const file = fileFor(request.url);
      if (!file) return new Response('Not found', { status: 404 });
      const type = MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
      const headers = { 'content-type': type };
      if (type.startsWith('text/html')) headers['content-security-policy'] = csp;
      return new Response(await fs.promises.readFile(file), { headers });
    });

    const ses = session.defaultSession;
    ses.webRequest.onBeforeRequest((details, callback) => {
      const allowed = /^(app|blob|data|devtools):/.test(details.url);
      callback({ cancel: !allowed });
    });
    ses.setPermissionRequestHandler((_contents, permission, callback) => callback(permission === 'persistent-storage'));
    ses.on('will-download', (_event, item) => {
      if (TEST_DOWNLOAD_DIR) {
        item.setSavePath(path.join(TEST_DOWNLOAD_DIR, item.getFilename()));
        return;
      }
      item.setSaveDialogOptions({ defaultPath: path.join(app.getPath('downloads'), item.getFilename()) });
    });

    registerBridge();
    createWindow();
  });

  app.on('window-all-closed', () => app.quit());
}
