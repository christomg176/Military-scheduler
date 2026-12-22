// Builds the Android app: `npm run build:android` → release/Ypiresies-<version>.apk
// (signed with the key in ~/.military-scheduler-signing, see README).
// `node scripts/android.mjs debug` builds the debug APK used by the tests.
//
// Finds a Java 21+ (JAVA_HOME, or ~/.jdks as Android Studio keeps them) and the
// Android SDK (ANDROID_HOME, or the default Android Studio location).
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, platform } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const android = join(root, 'android');
const variant = process.argv[2] === 'debug' ? 'debug' : 'release';
const windows = platform() === 'win32';
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

function javaMajor(home) {
  // `java -version` prints to stderr.
  const r = spawnSync(join(home, 'bin', windows ? 'java.exe' : 'java'), ['-version'], { encoding: 'utf8' });
  return Number(/version "(\d+)/.exec(`${r.stderr ?? ''}${r.stdout ?? ''}`)?.[1] ?? 0);
}

function findJava() {
  const candidates = [process.env.JAVA_HOME];
  const jdks = join(homedir(), '.jdks');
  if (existsSync(jdks)) candidates.push(...readdirSync(jdks).sort().reverse().map((d) => join(jdks, d)));
  const found = candidates.find((home) => home && javaMajor(home) >= 21);
  if (!found) throw new Error('Java 21 or newer is needed: set JAVA_HOME, or install one into ~/.jdks.');
  return found;
}

function findSdk() {
  const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT ?? (windows ? join(process.env.LOCALAPPDATA ?? '', 'Android', 'Sdk') : join(homedir(), 'Android', 'Sdk'));
  if (!existsSync(sdk)) throw new Error('Android SDK not found: install Android Studio or set ANDROID_HOME.');
  return sdk;
}

const sdk = findSdk();
const localProps = join(android, 'local.properties');
if (!existsSync(localProps)) writeFileSync(localProps, `sdk.dir=${sdk.replace(/\\/g, '\\\\').replace(/:/g, '\\:')}\n`);

const env = {
  ...process.env,
  JAVA_HOME: findJava(),
  ANDROID_HOME: sdk,
  // On Windows, trust the system certificate store too (antivirus HTTPS scanning,
  // company proxies) when Gradle downloads its build tools.
  ...(windows ? { JAVA_TOOL_OPTIONS: [process.env.JAVA_TOOL_OPTIONS, '-Djavax.net.ssl.trustStoreType=Windows-ROOT'].filter(Boolean).join(' ') } : {}),
};

const task = variant === 'debug' ? 'assembleDebug' : 'assembleRelease';
// Windows runs .bat files only through the shell; the path is quoted for spaces.
const gradlew = windows ? `"${join(android, 'gradlew.bat')}"` : './gradlew';
const run = spawnSync(`${gradlew} ${task} --console=plain`, { cwd: android, env, stdio: 'inherit', shell: true });
if (run.status !== 0) process.exit(run.status ?? 1);

const built = join(android, 'app', 'build', 'outputs', 'apk', variant, `app-${variant}.apk`);
const unsigned = join(android, 'app', 'build', 'outputs', 'apk', variant, `app-${variant}-unsigned.apk`);
const apk = existsSync(built) ? built : unsigned;
mkdirSync(join(root, 'release'), { recursive: true });
const target = join(root, 'release', `Ypiresies-${version}${variant === 'debug' ? '-debug' : ''}${apk === unsigned ? '-unsigned' : ''}.apk`);
copyFileSync(apk, target);
console.log(`\n${target}`);
if (apk === unsigned) console.log('Unsigned: create the signing key first (README → Android app), or Android will refuse to install it.');
