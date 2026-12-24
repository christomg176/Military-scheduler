'use strict';
// Microsoft Store (MSIX) installs. Plain functions, unit-tested without Electron.
const path = require('node:path');

/**
 * Where the data really is in a Store install. Windows redirects the app's
 * writes to %APPDATA% into the package's own folder,
 * %LOCALAPPDATA%\Packages\<family name>\LocalCache\Roaming\…, and removes that
 * folder when the app is uninstalled. The family name is Name_PublisherId, the
 * first and last parts of the install folder
 * …\WindowsApps\Name_Version_Arch_ResourceId_PublisherId\app\<exe>.
 * Anything unexpected: the path the app itself uses.
 */
function storeDataDir({ execPath, appData, localAppData, userData }) {
  const win = path.win32;
  const parts = win.basename(win.dirname(win.dirname(execPath))).split('_');
  const relative = win.relative(appData, userData);
  if (parts.length !== 5 || !parts[0] || !parts[4] || !localAppData || !relative || relative.startsWith('..') || win.isAbsolute(relative)) return userData;
  return win.join(localAppData, 'Packages', `${parts[0]}_${parts[4]}`, 'LocalCache', 'Roaming', relative);
}

module.exports = { storeDataDir };
