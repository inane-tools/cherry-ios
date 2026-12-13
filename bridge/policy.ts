// A port of the destination checks in cherry/electron/policy.mjs. That file
// imports node:path, so it cannot be bundled for the web view. policy.test.ts
// runs both on the same URLs, so the two copies cannot drift apart silently.
// The Swift side (NetworkPolicy.swift) repeats the same list for redirects,
// which happen inside URLSession where this code never sees them.

export const ALLOWED_HOSTS = [
  'youtube.com', 'youtu.be', 'youtubei.googleapis.com', 'googleapis.com', 'google.com', 'googlevideo.com',
  'ytimg.com', 'ggpht.com', 'googleusercontent.com', 'gstatic.com', 'lrclib.net', 'ws.audioscrobbler.com',
] as const;

const matches = (hostname: string, host: string) => hostname === host || hostname.endsWith('.' + host);

export function allowedRequest(value: string | URL): URL {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')
    || !ALLOWED_HOSTS.some(host => matches(url.hostname, host))) throw new Error('Refused network destination');
  return url;
}

export function mediaRequest(value: string | URL): URL {
  const url = allowedRequest(value);
  if (!matches(url.hostname, 'googlevideo.com')) throw new Error('Refused media destination');
  return url;
}

export function externalUrl(value: string): string {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Only HTTPS external links are supported');
  return url.href;
}
