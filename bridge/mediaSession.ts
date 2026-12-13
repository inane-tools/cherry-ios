// Lock screen and Control Center tweaks, applied to `navigator.mediaSession`
// before Cherry's renderer uses it, so Cherry itself stays unchanged.

// The lock screen shows either previous/next track or "skip N seconds"
// buttons. iOS picks the seconds buttons whenever the page has
// `seekforward`/`seekbackward` handlers, and Cherry registers them for
// desktop media keys (cherry/src/lib/desktop/event.ts). On the phone the
// track buttons matter more, so those two registrations become "no handler".
// Scrubbing (`seekto`) and every other action stay Cherry's.
const SECONDS_BUTTONS = new Set<MediaSessionAction>(['seekforward', 'seekbackward']);

export function preferTrackButtons(session: Pick<MediaSession, 'setActionHandler'>): void {
  const original = session.setActionHandler.bind(session);
  session.setActionHandler = (action, handler) =>
    original(action, SECONDS_BUTTONS.has(action) ? null : handler);
}

// Cherry sends the largest thumbnail the track already has, capped at 512 px
// (osStatus.ts), and song lists often carry only 60–120 px ones, which look
// blurry on the lock screen. Google's image CDN serves any size from the same
// URL (`=w60-h60-…` → `=w1024-h1024-…`), as Cherry's own `hiResThumbnail`
// relies on for the big player. ytimg.com video stills are left alone: their
// larger variants (maxresdefault) do not exist for every video.
const ARTWORK_SIZE = 1024;
const GOOGLE_CDN = /(^|\.)(googleusercontent\.com|ggpht\.com)$/;

export function largerArtwork(src: string, size = ARTWORK_SIZE): string {
  let host: string;
  try { host = new URL(src).hostname; } catch { return src; }
  if (!GOOGLE_CDN.test(host)) return src;
  return src.replace(/=w\d+-h\d+/, `=w${size}-h${size}`);
}

interface MetadataLike { artwork: ReadonlyArray<MediaImage> }

export function sharperArtwork(session: { metadata: MetadataLike | null }): void {
  let owner: object | null = Object.getPrototypeOf(session);
  let accessor: PropertyDescriptor | undefined;
  while (owner && !accessor) {
    accessor = Object.getOwnPropertyDescriptor(owner, 'metadata');
    owner = Object.getPrototypeOf(owner);
  }
  if (!accessor?.get || !accessor.set) return;
  const { get, set } = accessor;
  Object.defineProperty(session, 'metadata', {
    configurable: true,
    enumerable: true,
    get() { return get.call(session); },
    set(value: MetadataLike | null) {
      if (value?.artwork?.length) {
        value.artwork = value.artwork.map(image => ({ ...image, src: largerArtwork(image.src) }));
      }
      set.call(session, value);
    },
  });
}
