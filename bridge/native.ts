// The app's own Capacitor plugin (ios/App/App/CherryNativePlugin.swift).

export interface NativeCookie {
  name: string;
  value: string;
  domain: string;
  /** Seconds since 1970; absent for session cookies. */
  expirationDate?: number;
}

export interface LoginContext {
  accountIndex: number;
  selectedChannelId?: string;
}

export interface LoginStatus {
  open: boolean;
  url: string;
  cookies: NativeCookie[];
  /** ytcfg's SESSION_INDEX / DELEGATED_SESSION_ID once music.youtube.com loaded. */
  context: LoginContext | null;
}

export interface NativeResponse {
  status: number;
  headers: Record<string, string>;
  /** UTF-8 text, or base64 when the request asked for it. */
  body: string;
}

export interface CherryNativePlugin {
  fetch(options: { url: string; method: string; headers: Record<string, string>; body?: string | null; base64?: boolean }): Promise<NativeResponse>;
  keychainGet(options: { name: string }): Promise<{ value: string | null }>;
  keychainSet(options: { name: string; value: string | null }): Promise<void>;
  openLogin(): Promise<void>;
  closeLogin(): Promise<void>;
  loginStatus(): Promise<LoginStatus>;
  clearLoginData(): Promise<void>;
  openExternal(options: { url: string }): Promise<void>;
}

/** Settings storage (Capacitor Preferences in the app, a Map in tests). */
export interface KeyValueStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}
