import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

interface StoreModule {
  storeDataDir(p: { execPath: string; appData: string; localAppData: string | undefined; userData: string }): string;
}

const { storeDataDir } = createRequire(import.meta.url)('../../../desktop/store.cjs') as StoreModule;

const appData = 'C:\\Users\\Δοκιμή\\AppData\\Roaming';
const localAppData = 'C:\\Users\\Δοκιμή\\AppData\\Local';
const userData = `${appData}\\SmartMilitaryScheduler`;
const execPath = 'C:\\Program Files\\WindowsApps\\CHRISTOMG.SmartMilitaryScheduler_1.0.2.0_x64__abc123xyz\\app\\Ypiresies.exe';

describe('Microsoft Store install: where the data is', () => {
  it('points into the package folder that Windows uses (and deletes on uninstall)', () => {
    expect(storeDataDir({ execPath, appData, localAppData, userData })).toBe(
      `${localAppData}\\Packages\\CHRISTOMG.SmartMilitaryScheduler_abc123xyz\\LocalCache\\Roaming\\SmartMilitaryScheduler`,
    );
  });

  it('falls back to the app\'s own path when anything is unexpected', () => {
    expect(storeDataDir({ execPath: 'C:\\Apps\\Ypiresies\\Ypiresies.exe', appData, localAppData, userData })).toBe(userData);
    expect(storeDataDir({ execPath, appData, localAppData: undefined, userData })).toBe(userData);
    expect(storeDataDir({ execPath, appData, localAppData, userData: 'D:\\Data\\SmartMilitaryScheduler' })).toBe('D:\\Data\\SmartMilitaryScheduler');
  });
});
