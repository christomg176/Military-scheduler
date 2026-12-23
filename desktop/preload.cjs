/*
 * The only bridge between the page and the program. The page gets these few
 * functions and nothing else: no Node.js, no file system, no shell.
 * Everything else (files, Excel/PDF, backups) goes through the normal
 * browser file pickers and the "Save as" dialog.
 */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  /** { version, portable, dataDir, updates: { configured, enabled } } */
  info: () => ipcRenderer.invoke('app:info'),
  /** Turns the update check on or off; returns the new state. */
  setUpdateChecks: (on) => ipcRenderer.invoke('updates:set', on === true),
  /** { status: 'off' | 'current' | 'available' | 'error', version?, notes?, message? } */
  checkForUpdates: () => ipcRenderer.invoke('updates:check'),
  /** Opens the download link of the last found update in the default browser. */
  openUpdate: () => ipcRenderer.invoke('updates:open'),
});
