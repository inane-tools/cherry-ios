import { describe, expect, it } from 'vitest';
import { apiHeaders as desktopHeaders } from '../cherry/electron/network.mjs';
import { API_USER_AGENT, apiHeaders } from './headers';

const CASES: [string, Record<string, string>][] = [
  ['https://music.youtube.com/youtubei/v1/browse', {}],
  ['https://music.youtube.com/youtubei/v1/browse', { Authorization: 'SAPISIDHASH 123_abc', Cookie: 'SAPISID=x' }],
  ['https://music.youtube.com/youtubei/v1/browse', { authorization: 'SAPISIDHASH 1_a', origin: 'https://music.youtube.com' }],
  ['https://www.youtube.com/s/player/base.js', { 'User-Agent': 'custom', Host: 'x', 'Content-Length': '5', Connection: 'keep-alive' }],
  ['https://lrclib.net/api/get?x=1', { accept: 'application/json' }],
  ['https://i.ytimg.com/vi/x/hq.jpg', { 'transfer-encoding': 'chunked', upgrade: 'h2c' }],
];

describe('apiHeaders port', () => {
  it.each(CASES)('%s matches electron/network.mjs', (url, input) => {
    const theirs = Object.fromEntries(desktopHeaders(url, input, API_USER_AGENT));
    expect(apiHeaders(url, input)).toEqual(theirs);
  });
  it('refuses hosts outside the allowlist', () => {
    expect(() => apiHeaders('https://evil.com/', {})).toThrow('Refused network destination');
  });
});
