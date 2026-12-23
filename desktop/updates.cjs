/*
 * Optional update notifications for the Windows app.
 *
 * Off unless both are true:
 *  1. the build names an update feed ("appUpdates.feed" in package.json), and
 *  2. the user switched "check for updates" on in Settings.
 * Then the app downloads one small JSON file per launch, e.g.
 *   { "version": "1.0.1", "url": "https://…/SmartMilitaryScheduler-Setup.exe", "notes": "…" }
 * and tells the user when a newer version exists. It never downloads or
 * installs anything by itself, and sends nothing but that request.
 */
const fs = require('node:fs');
const path = require('node:path');

const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;

function parseVersion(v) {
  const m = SEMVER.exec(String(v ?? '').trim());
  return m ? m.slice(1).map(Number) : null;
}

/** True when `candidate` is a higher x.y.z version than `current`. */
function isNewer(candidate, current) {
  const a = parseVersion(candidate);
  const b = parseVersion(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

function isLocalHost(u) {
  return u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '[::1]';
}

/** https only; plain http only for this computer (tests, a local network share served by the user). */
function allowedUrl(raw) {
  try {
    const u = new URL(String(raw));
    if (u.username || u.password) return null;
    if (u.protocol === 'https:' || (u.protocol === 'http:' && isLocalHost(u))) return u.toString();
  } catch {
    // not a URL
  }
  return null;
}

/** Checks a downloaded feed and compares it with the running version. */
function readFeed(data, currentVersion) {
  if (!data || typeof data !== 'object') return { status: 'error', message: 'Μη έγκυρο αρχείο ενημερώσεων.' };
  if (!parseVersion(data.version)) return { status: 'error', message: 'Το αρχείο ενημερώσεων δεν έχει έγκυρη έκδοση.' };
  const url = allowedUrl(data.url);
  if (!url) return { status: 'error', message: 'Το αρχείο ενημερώσεων δεν έχει ασφαλή σύνδεσμο λήψης.' };
  if (!isNewer(data.version, currentVersion)) return { status: 'current', version: currentVersion };
  const notes = typeof data.notes === 'string' ? data.notes.slice(0, 2000) : '';
  return { status: 'available', version: String(data.version).trim(), url, notes };
}

/** The feed address: from the build (package.json), or MS_UPDATE_FEED for tests. */
function feedUrl(appRoot) {
  let configured = process.env.MS_UPDATE_FEED;
  if (configured === undefined) {
    try {
      configured = JSON.parse(fs.readFileSync(path.join(appRoot, 'package.json'), 'utf8')).appUpdates?.feed;
    } catch {
      configured = '';
    }
  }
  return configured ? allowedUrl(configured) : null;
}

/** The user's choice, kept next to the app's data. Default: off. */
function settingsFile(userData) {
  return path.join(userData, 'desktop-settings.json');
}

function loadEnabled(userData) {
  try {
    return JSON.parse(fs.readFileSync(settingsFile(userData), 'utf8')).updateChecks === true;
  } catch {
    return false;
  }
}

function saveEnabled(userData, on) {
  fs.mkdirSync(userData, { recursive: true });
  fs.writeFileSync(settingsFile(userData), JSON.stringify({ updateChecks: !!on }, null, 2));
}

/** Downloads and reads the feed. `fetcher` is a session's fetch, outside the app's blocked session. */
async function check(fetcher, url, currentVersion) {
  try {
    const res = await fetcher(url, { cache: 'no-store', signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return { status: 'error', message: `Ο διακομιστής ενημερώσεων απάντησε ${res.status}.` };
    const text = await res.text();
    if (text.length > 64 * 1024) return { status: 'error', message: 'Μη έγκυρο αρχείο ενημερώσεων.' };
    return readFeed(JSON.parse(text), currentVersion);
  } catch (e) {
    const timeout = e && e.name === 'TimeoutError';
    return { status: 'error', message: timeout ? 'Δεν υπήρξε απάντηση (χωρίς σύνδεση;).' : 'Δεν ήταν δυνατός ο έλεγχος (χωρίς σύνδεση;).' };
  }
}

module.exports = { isNewer, allowedUrl, readFeed, feedUrl, loadEnabled, saveEnabled, check };
