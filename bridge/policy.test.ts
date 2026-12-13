import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// The originals in the Cherry submodule: the ports must answer exactly as they do.
import * as desktop from '../cherry/electron/policy.mjs';
import { ALLOWED_HOSTS, allowedRequest, externalUrl, mediaRequest } from './policy';

const URLS = [
  'https://music.youtube.com/youtubei/v1/browse', 'https://www.youtube.com/', 'https://youtube.com/',
  'https://rr3---sn-abc.googlevideo.com/videoplayback?x=1', 'https://googlevideo.com/', 'https://i.ytimg.com/vi/x/hq.jpg',
  'https://lh3.googleusercontent.com/a', 'https://lrclib.net/api/get', 'https://ws.audioscrobbler.com/2.0/',
  'https://accounts.google.com/', 'https://www.gstatic.com/x.js', 'https://youtu.be/abc',
  'http://music.youtube.com/', 'https://music.youtube.com:8443/', 'https://music.youtube.com:443/',
  'https://user:pw@music.youtube.com/', 'https://evil.com/', 'https://youtube.com.evil.com/', 'https://notyoutube.com/',
  'https://evil.com/?u=https://youtube.com', 'cherry-media://stream/', 'file:///etc/passwd', 'https://googlevideo.com.evil.com/',
];

function outcome(check: (value: string) => URL, value: string): string {
  try { return check(value).href; } catch (error) { return 'refused: ' + (error as Error).message; }
}

describe('policy port', () => {
  it.each(URLS)('allowedRequest(%s) matches electron/policy.mjs', url => {
    expect(outcome(allowedRequest, url)).toBe(outcome(desktop.allowedRequest, url));
  });
  it.each(URLS)('mediaRequest(%s) matches electron/policy.mjs', url => {
    expect(outcome(mediaRequest, url)).toBe(outcome(desktop.mediaRequest, url));
  });
  it('externalUrl matches for https, http and credentials', () => {
    for (const url of ['https://inane.tools/cherry', 'http://inane.tools/', 'https://a:b@inane.tools/', 'javascript:alert(1)']) {
      let mine: string; let theirs: string;
      try { mine = externalUrl(url); } catch (e) { mine = 'refused: ' + (e as Error).message; }
      try { theirs = desktop.externalUrl(url); } catch (e) { theirs = 'refused: ' + (e as Error).message; }
      expect(mine).toBe(theirs);
    }
  });
  it('the Swift NetworkPolicy lists the same hosts', () => {
    const swift = readFileSync(new URL('../ios/App/App/NetworkPolicy.swift', import.meta.url), 'utf8');
    const list = swift.match(/static let hosts = \[([\s\S]*?)\]/)?.[1] ?? '';
    expect([...list.matchAll(/"([^"]+)"/g)].map(m => m[1])).toEqual([...ALLOWED_HOSTS]);
  });
});
