// The iOS stand-in for Electron's `commands` table in cherry/electron/main.mjs.
// Cherry's renderer talks to `window.cherryDesktop.invoke(command, args)`;
// here each command is served by Capacitor (Preferences, the CherryNative
// plugin) or answered as a no-op where the desktop feature has no iOS meaning.
// Commands the renderer handles itself on non-Linux platforms (media_now_playing,
// media_cleared → navigator.mediaSession) never reach this table.

import { captureYouTubeSession } from '../cherry/electron/login.mjs';
import { apiHeaders } from './headers';
import { allowedRequest, externalUrl } from './policy';
import type { CherryNativePlugin, KeyValueStore, LoginContext, NativeCookie } from './native';

export type Command = (args: Record<string, unknown>) => unknown;

export interface CommandDeps {
  native: CherryNativePlugin;
  prefs: KeyValueStore;
  reload: () => void;
  now?: () => number;
}

const SETTINGS_KEY = 'cherry.settings';
const METHODS = ['GET', 'POST', 'PUT', 'DELETE', 'HEAD'];
const MAX_BODY = 20 * 1024 * 1024;

const NOT_ON_IOS = (feature: string) => () => { throw new Error(feature + ' is not available in Cherry for iOS yet.'); };
const noop = () => undefined;

/** Electron's updater state, as the Settings → About panel reads it. iOS
 *  builds update by installing a newer .ipa with SideStore. */
const UPDATE_STATE = { environment: 'manual', initialized: true, phase: 'idle', version: '', notes: '', received: 0, total: 0, error: '' };

export function createCommands({ native, prefs, reload, now = Date.now }: CommandDeps): Record<string, Command> {
  // Mirrors main.mjs: a sign-in counts only while an attempt is open, and a
  // poll that resolves after Cancel (generation bump) must not finish it.
  let loginAttempt = false;
  let loginGeneration = 0;
  let loginContext: Partial<LoginContext> = {};

  async function keychainJson(name: string): Promise<unknown> {
    const { value } = await native.keychainGet({ name });
    if (!value) return null;
    try { return JSON.parse(value); } catch { return null; }
  }

  async function capturedSession() {
    const status = await native.loginStatus();
    if (status.context && Number.isInteger(status.context.accountIndex) && status.context.accountIndex >= 0) loginContext = status.context;
    if (!Number.isInteger(loginContext.accountIndex)) throw new Error('Waiting for the YouTube Music account page to finish loading.');
    // login.mjs reads a cookie store keyed by URL; WKHTTPCookieStore has one
    // jar, and captureYouTubeSession keeps only youtube.com cookies anyway.
    const store = { get: async (_query: { url: string }): Promise<NativeCookie[]> => status.cookies };
    return { status, session: await captureYouTubeSession(store, now(), loginContext) };
  }

  async function clearAuth(): Promise<void> {
    loginGeneration++;
    loginAttempt = false;
    loginContext = {};
    await native.closeLogin().catch(noop);
    await native.keychainSet({ name: 'auth', value: null });
    await native.clearLoginData();
  }

  return {
    desktop_platform: () => 'other',

    'settings:get': async ({ key }) => {
      if (key !== 'settings') throw new Error('Unknown settings key');
      const raw = await prefs.get(SETTINGS_KEY);
      if (!raw) return {};
      try { return JSON.parse(raw); } catch { return {}; }
    },
    'settings:set': async ({ key, value }) => {
      if (key !== 'settings' || !value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid settings');
      await prefs.set(SETTINGS_KEY, JSON.stringify(value));
    },

    // The YouTube session and Last.fm secrets go to the iOS Keychain, like the
    // OS keychain on desktop; Preferences (UserDefaults) is plain text.
    auth_load: () => keychainJson('auth'),
    auth_save: async ({ session }) => {
      const value = session as { kind?: unknown; cookie?: unknown } | undefined;
      if (value?.kind !== 'cookie' || typeof value.cookie !== 'string' || value.cookie.length > 100000) throw new Error('Invalid session');
      await native.keychainSet({ name: 'auth', value: JSON.stringify(value) });
      return value;
    },
    auth_clear: clearAuth,
    secret_load: async ({ name }) => {
      if (name !== 'lastfm') throw new Error('Unknown secret');
      return (await native.keychainGet({ name: 'lastfm' })).value;
    },
    secret_save: async ({ name, value }) => {
      if (name !== 'lastfm' || typeof value !== 'string' || value.length > 100000) throw new Error('Invalid secret');
      await native.keychainSet({ name: 'lastfm', value: value || null });
    },

    http_proxy_fetch: async ({ url, method = 'GET', headers = {}, body }) => {
      const verb = String(method).toUpperCase();
      if (!METHODS.includes(verb) || (body && (typeof body !== 'string' || body.length > MAX_BODY))) throw new Error('Invalid HTTP request');
      const target = allowedRequest(String(url)).href;
      const clean = apiHeaders(target, headers as Record<string, string>);
      return native.fetch({ url: target, method: verb, headers: clean, body: (body as string | undefined) ?? null });
    },
    http_proxy_fetch_base64: async ({ url }) => {
      const target = allowedRequest(String(url)).href;
      const response = await native.fetch({ url: target, method: 'GET', headers: apiHeaders(target, {}), base64: true });
      return response.body;
    },

    open_ytm_login: async () => {
      loginAttempt = true;
      loginContext = {};
      await native.openLogin();
    },
    close_ytm_login: async () => { loginAttempt = false; await native.closeLogin(); },
    ytm_login_status: async () => {
      const status = await native.loginStatus();
      const loggedIn = loginAttempt && await capturedSession().then(() => true, () => false);
      return { open: status.open, url: status.url, loggedIn };
    },
    ytm_login_finish: async () => {
      const generation = loginGeneration;
      if (!loginAttempt) throw new Error('Sign-in was cancelled.');
      const { session } = await capturedSession();
      if (generation !== loginGeneration || !loginAttempt) throw new Error('Sign-in was cancelled.');
      await native.keychainSet({ name: 'auth', value: JSON.stringify(session) });
      if (generation !== loginGeneration) throw new Error('Sign-in was cancelled.');
      await native.closeLogin();
      loginAttempt = false;
      return session;
    },

    'app:open-url': ({ url }) => native.openExternal({ url: externalUrl(String(url)) }),
    'app:relaunch': () => reload(),

    cache_size: () => null,
    // WKWebView's HTTP cache holds only the app's own bundled files here.
    clear_cache: () => ({ removed: [], locked: [] }),
    clear_local_data: async () => {
      const removed: string[] = [];
      const locked: string[] = [];
      for (const [name, run] of [
        ['saved sign-in', clearAuth],
        ['Last.fm credentials', () => native.keychainSet({ name: 'lastfm', value: null })],
        ['settings', () => prefs.remove(SETTINGS_KEY)],
      ] as const) {
        try { await run(); removed.push(name); } catch { locked.push('locked:' + name); }
      }
      return [...removed, ...locked];
    },

    updater_state: () => UPDATE_STATE,
    updater_check: () => UPDATE_STATE,
    updater_download: () => UPDATE_STATE,
    updater_install: () => UPDATE_STATE,

    // The phone owns the window: no captions, zoom, tray, jump list or title.
    'window:minimize': noop,
    'window:close': noop,
    'window:toggle-maximize': noop,
    'window:is-maximized': () => false,
    'window:is-fullscreen': () => false,
    'window:cursor-inside': () => true,
    'window:title': noop,
    set_window_controls_theme: noop,
    set_window_zoom: noop,
    update_tray: noop,
    update_jump_list: noop,
    jump_artwork_cached: () => true,
    cache_jump_artwork: noop,
    take_playlist_launch: () => null,
    open_devtools: noop,
    close_devtools: noop,
    media_now_playing: noop,
    media_cleared: noop,

    // Discord needs a local IPC socket that iOS apps cannot reach.
    discord_set_app_id: noop,
    discord_status: () => ({ connected: false }),
    discord_clear_presence: noop,
    discord_set_presence: noop,

    lastfm_get_token: NOT_ON_IOS('Last.fm'),
    lastfm_get_session: NOT_ON_IOS('Last.fm'),
    lastfm_now_playing: NOT_ON_IOS('Last.fm'),
    lastfm_scrobble: NOT_ON_IOS('Last.fm'),
    migration_inspect: NOT_ON_IOS('Importing data'),
    migration_import: NOT_ON_IOS('Importing data'),
    upload_playlist_thumbnail: NOT_ON_IOS('Uploading playlist images'),
  };
}

/** `window.cherryDesktop` for iOS. */
export function createBridge(commands: Record<string, Command>) {
  return {
    platform: 'ios',
    async invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
      if (!Object.hasOwn(commands, command)) throw new Error('Desktop feature not ported: ' + String(command));
      if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('Invalid command arguments');
      return (await commands[command](args)) as T;
    },
    // No main-process events on iOS (updater, tray, window). Media keys and
    // the lock screen go through navigator.mediaSession in event.ts.
    subscribe(_event: string, _callback: (payload: unknown) => void): () => void { return noop; },
  };
}
