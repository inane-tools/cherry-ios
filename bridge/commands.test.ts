import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createBridge, createCommands } from './commands';
import type { CherryNativePlugin, KeyValueStore, LoginStatus, NativeCookie, NativeResponse } from './native';

const SIGNED_IN: NativeCookie[] = [
  { name: 'SAPISID', value: 'sap', domain: '.youtube.com', expirationDate: 2e9 },
  { name: 'SID', value: 'sid', domain: '.youtube.com', expirationDate: 2e9 },
  // Google's own SID must never replace YouTube's.
  { name: 'SID', value: 'google', domain: '.google.com', expirationDate: 2e9 },
];

function setup() {
  const keychain = new Map<string, string>();
  const prefsMap = new Map<string, string>();
  let status: LoginStatus = { open: false, url: '', cookies: [], context: null };
  const native = {
    fetch: vi.fn(async (_options: Parameters<CherryNativePlugin['fetch']>[0]): Promise<NativeResponse> => ({ status: 200, headers: { 'content-type': 'application/json' }, body: '{}' })),
    keychainGet: vi.fn(async ({ name }: { name: string }) => ({ value: keychain.get(name) ?? null })),
    keychainSet: vi.fn(async ({ name, value }: { name: string; value: string | null }) => { if (value) keychain.set(name, value); else keychain.delete(name); }),
    openLogin: vi.fn(async () => { status = { ...status, open: true, url: 'https://music.youtube.com/' }; }),
    closeLogin: vi.fn(async () => { status = { ...status, open: false, url: '' }; }),
    loginStatus: vi.fn(async () => status),
    clearLoginData: vi.fn(async () => { status = { ...status, cookies: [] }; }),
    openExternal: vi.fn(async () => {}),
  } satisfies CherryNativePlugin;
  const prefs: KeyValueStore = {
    get: async key => prefsMap.get(key) ?? null,
    set: async (key, value) => { prefsMap.set(key, value); },
    remove: async key => { prefsMap.delete(key); },
  };
  const reload = vi.fn();
  const bridge = createBridge(createCommands({ native, prefs, reload, now: () => 1_700_000_000_000 }));
  return { bridge, native, keychain, prefsMap, reload, setStatus: (next: Partial<LoginStatus>) => { status = { ...status, ...next }; } };
}

let t: ReturnType<typeof setup>;
beforeEach(() => { t = setup(); });

describe('bridge', () => {
  it('rejects unknown commands like the Electron handler', async () => {
    await expect(t.bridge.invoke('rm_rf')).rejects.toThrow('Desktop feature not ported: rm_rf');
    await expect(t.bridge.invoke('desktop_platform', [] as never)).rejects.toThrow('Invalid command arguments');
  });
  it('reports a platform with no window controls', async () => {
    expect(t.bridge.platform).toBe('ios');
    expect(await t.bridge.invoke('desktop_platform')).toBe('other');
  });
});

describe('settings', () => {
  it('round-trips the settings object through Preferences', async () => {
    expect(await t.bridge.invoke('settings:get', { key: 'settings' })).toEqual({});
    await t.bridge.invoke('settings:set', { key: 'settings', value: { volume: 0.5 } });
    expect(await t.bridge.invoke('settings:get', { key: 'settings' })).toEqual({ volume: 0.5 });
  });
  it('refuses other keys and non-objects', async () => {
    await expect(t.bridge.invoke('settings:get', { key: 'other' })).rejects.toThrow('Unknown settings key');
    await expect(t.bridge.invoke('settings:set', { key: 'settings', value: [1] })).rejects.toThrow('Invalid settings');
  });
  it('survives a corrupt stored value', async () => {
    t.prefsMap.set('cherry.settings', '{oops');
    expect(await t.bridge.invoke('settings:get', { key: 'settings' })).toEqual({});
  });
});

describe('secrets', () => {
  it('keeps the session in the Keychain and validates it', async () => {
    await expect(t.bridge.invoke('auth_save', { session: { kind: 'oauth' } })).rejects.toThrow('Invalid session');
    await t.bridge.invoke('auth_save', { session: { kind: 'cookie', cookie: 'SID=1' } });
    expect(await t.bridge.invoke('auth_load')).toEqual({ kind: 'cookie', cookie: 'SID=1' });
    expect(t.prefsMap.size).toBe(0);
  });
  it('only knows the lastfm secret', async () => {
    await expect(t.bridge.invoke('secret_load', { name: 'auth' })).rejects.toThrow('Unknown secret');
    await t.bridge.invoke('secret_save', { name: 'lastfm', value: '{"k":1}' });
    expect(await t.bridge.invoke('secret_load', { name: 'lastfm' })).toBe('{"k":1}');
  });
});

describe('http_proxy_fetch', () => {
  it('sends allowed requests with the desktop relay headers', async () => {
    const result = await t.bridge.invoke('http_proxy_fetch', {
      url: 'https://music.youtube.com/youtubei/v1/browse', method: 'post',
      headers: { Authorization: 'SAPISIDHASH 1_a', 'Content-Length': '2' }, body: '{}',
    });
    expect(result).toEqual({ status: 200, headers: { 'content-type': 'application/json' }, body: '{}' });
    const sent = t.native.fetch.mock.calls[0][0];
    expect(sent.method).toBe('POST');
    expect(sent.headers.origin).toBe('https://www.youtube.com');
    expect(sent.headers['x-origin']).toBe('https://www.youtube.com');
    expect(sent.headers['content-length']).toBeUndefined();
  });
  it('refuses destinations, methods and oversized bodies before reaching native code', async () => {
    await expect(t.bridge.invoke('http_proxy_fetch', { url: 'https://evil.com/' })).rejects.toThrow('Refused network destination');
    await expect(t.bridge.invoke('http_proxy_fetch', { url: 'https://music.youtube.com/', method: 'PATCH' })).rejects.toThrow('Invalid HTTP request');
    await expect(t.bridge.invoke('http_proxy_fetch', { url: 'https://music.youtube.com/', method: 'POST', body: 'x'.repeat(20 * 1024 * 1024 + 1) })).rejects.toThrow('Invalid HTTP request');
    expect(t.native.fetch).not.toHaveBeenCalled();
  });
  it('returns base64 bodies for artwork', async () => {
    t.native.fetch.mockResolvedValueOnce({ status: 200, headers: {}, body: 'aGk=' });
    expect(await t.bridge.invoke('http_proxy_fetch_base64', { url: 'https://i.ytimg.com/x.jpg' })).toBe('aGk=');
    expect(t.native.fetch.mock.calls[0][0].base64).toBe(true);
  });
});

describe('sign-in', () => {
  it('is not signed in until the account page reports its context', async () => {
    await t.bridge.invoke('open_ytm_login');
    t.setStatus({ cookies: SIGNED_IN });
    expect(await t.bridge.invoke('ytm_login_status')).toEqual({ open: true, url: 'https://music.youtube.com/', loggedIn: false });
    t.setStatus({ context: { accountIndex: 1, selectedChannelId: 'UCbrand' } });
    expect(await t.bridge.invoke('ytm_login_status')).toMatchObject({ loggedIn: true });
  });
  it('captures only YouTube cookies, saves them in the Keychain and closes the sheet', async () => {
    await t.bridge.invoke('open_ytm_login');
    t.setStatus({ cookies: SIGNED_IN, context: { accountIndex: 1, selectedChannelId: 'UCbrand' } });
    const session = await t.bridge.invoke<Record<string, unknown>>('ytm_login_finish');
    expect(session).toEqual({ kind: 'cookie', accountIndex: 1, selectedChannelId: 'UCbrand', cookie: 'SAPISID=sap; SID=sid', savedAt: 1_700_000_000_000 });
    expect(JSON.parse(t.keychain.get('auth')!)).toEqual(session);
    expect(t.native.closeLogin).toHaveBeenCalled();
  });
  it('keeps the last context the page reported after the sheet stops reporting it', async () => {
    await t.bridge.invoke('open_ytm_login');
    t.setStatus({ cookies: SIGNED_IN, context: { accountIndex: 2 } });
    await t.bridge.invoke('ytm_login_status');
    t.setStatus({ context: null });
    expect(await t.bridge.invoke('ytm_login_finish')).toMatchObject({ accountIndex: 2 });
  });
  it('never finishes an attempt the user cancelled', async () => {
    await t.bridge.invoke('open_ytm_login');
    t.setStatus({ cookies: SIGNED_IN, context: { accountIndex: 0 } });
    await t.bridge.invoke('close_ytm_login');
    expect(await t.bridge.invoke('ytm_login_status')).toMatchObject({ loggedIn: false });
    await expect(t.bridge.invoke('ytm_login_finish')).rejects.toThrow('Sign-in was cancelled.');
    expect(t.keychain.has('auth')).toBe(false);
  });
  it('drops a finish that resolves after sign-out', async () => {
    await t.bridge.invoke('open_ytm_login');
    t.setStatus({ cookies: SIGNED_IN, context: { accountIndex: 0 } });
    let release!: () => void;
    t.native.loginStatus.mockImplementationOnce(() => new Promise(resolve => {
      release = () => resolve({ open: true, url: '', cookies: SIGNED_IN, context: { accountIndex: 0 } });
    }));
    const finishing = t.bridge.invoke('ytm_login_finish');
    await t.bridge.invoke('auth_clear');
    release();
    await expect(finishing).rejects.toThrow('Sign-in was cancelled.');
    expect(t.keychain.has('auth')).toBe(false);
  });
  it('signing out clears the Keychain entry and the sign-in cookies', async () => {
    t.keychain.set('auth', '{"kind":"cookie","cookie":"SID=1"}');
    await t.bridge.invoke('auth_clear');
    expect(t.keychain.has('auth')).toBe(false);
    expect(t.native.clearLoginData).toHaveBeenCalled();
  });
});

describe('desktop-only features', () => {
  it('answers window, tray and Discord commands without side effects', async () => {
    for (const command of ['window:minimize', 'window:close', 'update_tray', 'update_jump_list', 'discord_set_presence', 'set_window_zoom', 'media_now_playing']) {
      await expect(t.bridge.invoke(command, {})).resolves.toBeUndefined();
    }
    expect(await t.bridge.invoke('window:is-maximized')).toBe(false);
    expect(await t.bridge.invoke('updater_state')).toMatchObject({ phase: 'idle', initialized: true });
    expect(await t.bridge.invoke('take_playlist_launch')).toBeNull();
  });
  it('says plainly what is missing', async () => {
    await expect(t.bridge.invoke('lastfm_get_token', {})).rejects.toThrow('Last.fm is not available in Cherry for iOS yet.');
  });
  it('opens only HTTPS links', async () => {
    await expect(t.bridge.invoke('app:open-url', { url: 'http://inane.tools/' })).rejects.toThrow('Only HTTPS');
    await t.bridge.invoke('app:open-url', { url: 'https://inane.tools/cherry' });
    expect(t.native.openExternal).toHaveBeenCalledWith({ url: 'https://inane.tools/cherry' });
  });
  it('clears everything the iOS build stores', async () => {
    t.keychain.set('auth', 'x'); t.keychain.set('lastfm', 'y'); t.prefsMap.set('cherry.settings', '{}');
    expect(await t.bridge.invoke('clear_local_data')).toEqual(['saved sign-in', 'Last.fm credentials', 'settings']);
    expect(t.keychain.size + t.prefsMap.size).toBe(0);
  });
  it('relaunch reloads the page', async () => {
    await t.bridge.invoke('app:relaunch');
    expect(t.reload).toHaveBeenCalled();
  });
});
