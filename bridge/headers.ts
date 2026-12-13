import { allowedRequest } from './policy';

/** Desktop Safari, so YouTube answers the WEB_REMIX client the way it answers
 *  Cherry's desktop Chrome agent (Electron strips its own tokens the same way).
 *  The sign-in sheet uses the phone's own Safari agent instead. */
export const API_USER_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';

const GOOGLE = ['youtube.com', 'google.com', 'googleapis.com', 'googlevideo.com', 'ytimg.com', 'ggpht.com'];

/** A port of `apiHeaders` in cherry/electron/network.mjs (it imports node-only
 *  code). Lower-cased names, as the Electron relay produces through Headers. */
export function apiHeaders(value: string, input: Record<string, string>, userAgent = API_USER_AGENT): Record<string, string> {
  const url = allowedRequest(value);
  const headers: Record<string, string> = {};
  for (const [name, v] of Object.entries(input ?? {})) headers[name.toLowerCase()] = String(v);
  // URLSession owns these; a stale content-length would corrupt the request.
  for (const name of ['host', 'connection', 'content-length', 'transfer-encoding', 'upgrade']) delete headers[name];
  headers['user-agent'] ??= userAgent;
  if (GOOGLE.some(host => url.hostname === host || url.hostname.endsWith('.' + host))) {
    // youtubei.js v18 hashes SAPISID against www.youtube.com, including for Music.
    const signed = /^SAPISIDHASH\s/.test(headers.authorization ?? '');
    headers.origin ??= signed ? 'https://www.youtube.com' : 'https://music.youtube.com';
    if (signed) headers['x-origin'] ??= headers.origin;
  }
  return headers;
}
