// After `npm run build:windows`: writes release/latest.json, the small file the
// Windows app reads to tell users about a new version (only if they turned the
// check on, and only if package.json → appUpdates.feed is set).
// Publish latest.json at the `feed` address together with the installer.
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync, writeFileSync } from 'node:fs';

const root = fileURLToPath(new URL('..', import.meta.url));
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const { feed = '', download = '' } = pkg.appUpdates ?? {};

if (!feed || !download) {
  console.log('Update notices are off (package.json → appUpdates.feed / download are empty): no latest.json written.');
} else {
  if (!download.startsWith('https://')) throw new Error('appUpdates.download must be an https:// link.');
  const notes = process.env.RELEASE_NOTES ?? '';
  const out = join(root, 'release', 'latest.json');
  writeFileSync(out, `${JSON.stringify({ version: pkg.version, url: download, notes }, null, 2)}\n`);
  console.log(`${out} → publish it at ${feed}`);
}
