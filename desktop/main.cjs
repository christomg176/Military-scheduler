/*
 * Windows app: an Electron window around the same app, built with
 * `vite build --mode windows` into dist-windows/.
 *
 * - The files are served from inside the program on the private `app://`
 *   scheme, so routes, IndexedDB and module scripts behave as on a website,
 *   and the data stays in the user's profile across restarts and updates.
 * - No network: every request that is not the app itself is cancelled, and
 *   the app has no auto-updater, telemetry or spell-check downloads.
 * - Downloads (Excel, PDF, backups) open the Windows "Save as" dialog.
 */
const { app, BrowserWindow, Menu, protocol, session } = require('electron');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const SCHEME = 'app';
const ORIGIN = `${SCHEME}://local`;
const ROOT = path.join(__dirname, '..', 'dist-windows');
// Tests use their own profile and save downloads without asking.
const TEST_DOWNLOAD_DIR = process.env.MS_TEST_DOWNLOAD_DIR;
if (process.env.MS_TEST_USER_DATA) app.setPath('userData', process.env.MS_TEST_USER_DATA);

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

    createWindow();
  });

  app.on('window-all-closed', () => app.quit());
}
