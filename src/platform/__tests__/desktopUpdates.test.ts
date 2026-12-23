import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

interface UpdatesModule {
  isNewer(a: string, b: string): boolean;
  allowedUrl(u: unknown): string | null;
  readFeed(data: unknown, current: string): { status: string; version?: string; url?: string; notes?: string; message?: string };
  loadEnabled(dir: string): boolean;
  saveEnabled(dir: string, on: boolean): void;
  check(fetcher: (url: string, init?: unknown) => Promise<Response>, url: string, current: string): Promise<{ status: string; version?: string; message?: string }>;
}

// The Windows app's main-process module (plain CommonJS, runs in Electron).
const updates = createRequire(import.meta.url)('../../../desktop/updates.cjs') as UpdatesModule;

describe('Windows update notices (main process)', () => {
  it('compares x.y.z versions numerically', () => {
    expect(updates.isNewer('1.0.1', '1.0.0')).toBe(true);
    expect(updates.isNewer('1.10.0', '1.9.9')).toBe(true);
    expect(updates.isNewer('2.0.0', '10.0.0')).toBe(false);
    expect(updates.isNewer('1.0.0', '1.0.0')).toBe(false);
    expect(updates.isNewer('1.0', '0.9.0')).toBe(false);
    expect(updates.isNewer('1.0.0-beta', '0.9.0')).toBe(false);
  });

  it('accepts only https links (plain http only on this computer)', () => {
    expect(updates.allowedUrl('https://example.org/latest.json')).toBe('https://example.org/latest.json');
    expect(updates.allowedUrl('http://127.0.0.1:8080/latest.json')).toBe('http://127.0.0.1:8080/latest.json');
    expect(updates.allowedUrl('http://example.org/latest.json')).toBeNull();
    expect(updates.allowedUrl('file:///C:/evil.exe')).toBeNull();
    expect(updates.allowedUrl('javascript:alert(1)')).toBeNull();
    expect(updates.allowedUrl('https://user:pw@example.org/')).toBeNull();
    expect(updates.allowedUrl(42)).toBeNull();
  });

  it('reads a feed: newer, current, or invalid', () => {
    expect(updates.readFeed({ version: '1.2.0', url: 'https://example.org/Setup.exe', notes: 'Διορθώσεις' }, '1.0.0')).toEqual({ status: 'available', version: '1.2.0', url: 'https://example.org/Setup.exe', notes: 'Διορθώσεις' });
    expect(updates.readFeed({ version: '1.0.0', url: 'https://example.org/Setup.exe' }, '1.0.0')).toEqual({ status: 'current', version: '1.0.0' });
    expect(updates.readFeed({ version: 'latest', url: 'https://example.org/' }, '1.0.0').status).toBe('error');
    expect(updates.readFeed({ version: '9.0.0', url: 'file:///C:/x.exe' }, '1.0.0').status).toBe('error');
    expect(updates.readFeed(null, '1.0.0').status).toBe('error');
    expect(updates.readFeed({ version: '9.0.0', url: 'https://example.org/', notes: 'x'.repeat(5000) }, '1.0.0').notes).toHaveLength(2000);
  });

  it('is off by default and remembers the choice', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ms-upd-'));
    try {
      expect(updates.loadEnabled(dir)).toBe(false);
      updates.saveEnabled(dir, true);
      expect(updates.loadEnabled(dir)).toBe(true);
      updates.saveEnabled(dir, false);
      expect(updates.loadEnabled(dir)).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reports server errors and no connection without throwing', async () => {
    const ok = await updates.check(async () => new Response(JSON.stringify({ version: '1.0.1', url: 'https://example.org/s.exe' })), 'https://example.org/latest.json', '1.0.0');
    expect(ok).toMatchObject({ status: 'available', version: '1.0.1' });
    expect((await updates.check(async () => new Response('', { status: 404 }), 'https://x/', '1.0.0')).message).toContain('404');
    expect((await updates.check(async () => Promise.reject(new TypeError('net::ERR_INTERNET_DISCONNECTED')), 'https://x/', '1.0.0')).status).toBe('error');
    expect((await updates.check(async () => new Response('<html>'), 'https://x/', '1.0.0')).status).toBe('error');
  });
});
