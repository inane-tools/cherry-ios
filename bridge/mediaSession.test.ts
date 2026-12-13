import { describe, expect, it } from 'vitest';
import { largerArtwork, preferTrackButtons, sharperArtwork } from './mediaSession';

function fakeSession() {
  const handlers = new Map<string, MediaSessionActionHandler | null>();
  const session = {
    setActionHandler(action: MediaSessionAction, handler: MediaSessionActionHandler | null) { handlers.set(action, handler); },
  };
  return { session, handlers };
}

describe('preferTrackButtons', () => {
  it('keeps the seconds buttons off so iOS shows previous/next track', () => {
    const { session, handlers } = fakeSession();
    preferTrackButtons(session);
    const handler = () => {};
    // The order Cherry's event.ts registers them in.
    for (const action of ['play', 'pause', 'nexttrack', 'previoustrack', 'seekto', 'seekforward', 'seekbackward'] as const) {
      session.setActionHandler(action, handler);
    }
    expect(handlers.get('seekforward')).toBeNull();
    expect(handlers.get('seekbackward')).toBeNull();
    for (const action of ['play', 'pause', 'nexttrack', 'previoustrack', 'seekto']) expect(handlers.get(action)).toBe(handler);
  });

  it('still lets Cherry clear any handler', () => {
    const { session, handlers } = fakeSession();
    preferTrackButtons(session);
    session.setActionHandler('nexttrack', () => {});
    session.setActionHandler('nexttrack', null);
    expect(handlers.get('nexttrack')).toBeNull();
  });
});

describe('largerArtwork', () => {
  it('asks Google\'s image CDN for a 1024 px version', () => {
    expect(largerArtwork('https://lh3.googleusercontent.com/abc=w60-h60-l90-rj')).toBe('https://lh3.googleusercontent.com/abc=w1024-h1024-l90-rj');
    expect(largerArtwork('https://yt3.ggpht.com/abc=w120-h120-p')).toBe('https://yt3.ggpht.com/abc=w1024-h1024-p');
  });
  it('leaves other hosts and malformed URLs alone', () => {
    expect(largerArtwork('https://i.ytimg.com/vi/x/hqdefault.jpg')).toBe('https://i.ytimg.com/vi/x/hqdefault.jpg');
    expect(largerArtwork('https://evil.com/a=w60-h60')).toBe('https://evil.com/a=w60-h60');
    expect(largerArtwork('not a url')).toBe('not a url');
  });
});

describe('sharperArtwork', () => {
  class FakeSession {
    #metadata: { artwork: MediaImage[] } | null = null;
    get metadata() { return this.#metadata; }
    set metadata(value) { this.#metadata = value; }
  }

  it('upgrades the artwork Cherry sets, keeping the rest', () => {
    const session = new FakeSession();
    sharperArtwork(session);
    session.metadata = { artwork: [{ src: 'https://lh3.googleusercontent.com/a=w120-h120-l90-rj', sizes: '120x120' }] };
    expect(session.metadata?.artwork).toEqual([{ src: 'https://lh3.googleusercontent.com/a=w1024-h1024-l90-rj', sizes: '120x120' }]);
  });
  it('still lets Cherry clear the metadata', () => {
    const session = new FakeSession();
    sharperArtwork(session);
    session.metadata = { artwork: [] };
    session.metadata = null;
    expect(session.metadata).toBeNull();
  });
});
