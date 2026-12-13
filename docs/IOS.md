# Cherry for iOS (proof of concept)

Cherry's Svelte renderer running in a Capacitor app on iPhone. You build it
with free GitHub Actions macOS runners, and you sideload it with SideStore and
a free Apple ID. It needs no Mac and no paid Apple Developer Program.

**Goal of the PoC:** sign in to YouTube Music and play a track that keeps
playing in the background and on the lock screen.

**State (2026-12-13):** runs on an iPhone (sideloaded). The goal is
met: sign-in works, and music plays on in the background and on the lock
screen, including the next track. See [Tried on an iPhone](#tried-on-an-iphone)
and [Known gaps](#known-gaps).

## How it works

```
cherry-ios/
├── cherry/            Cherry, as a git submodule (unchanged, pinned to a tag)
├── bridge/            window.cherryDesktop for iOS (TypeScript, bundled by esbuild)
├── scripts/           build-web.mjs: Cherry's build → www/ + bridge injected
├── ios/App/App/       Xcode project; Cherry*.swift, Keychain, NetworkPolicy, …
└── .github/workflows/ios-unsigned.yml
```

Cherry's renderer talks to its Electron shell only through
`window.cherryDesktop.invoke(command, args)`. This repo provides the same
object on iOS, so **Cherry needs no changes**. The commands map like this:

| Electron (cherry/electron) | iOS (this repo) |
|---|---|
| `http_proxy_fetch` → Chromium net relay, host allowlist, redirect checks | `bridge/commands.ts` checks the host and builds the headers (ports of `policy.mjs` / `apiHeaders`). The request goes through `CherryNativePlugin.fetch`, an ephemeral URLSession that has no cookie jar, re-checks every redirect, drops cookies on a cross-origin redirect and caps the response at 32 MB. |
| `cherry-media://` protocol (googlevideo relay) | `MediaSchemeHandler.swift`, a `WKURLSchemeHandler` for the same scheme. It forwards only Range, sends a browser User-Agent and `Accept-Encoding: identity`, allows only googlevideo.com (including redirects), and adds CORS headers. |
| settings file (`settings:get/set`) | Capacitor Preferences (UserDefaults) |
| OS keychain (`auth_*`, `secret_*`) | iOS Keychain (`AfterFirstUnlockThisDeviceOnly`) |
| Login window + `captureYouTubeSession` | `LoginViewController.swift`: a WKWebView sheet showing music.youtube.com, where main-frame navigation stays on youtube.com and google.com. The bridge reads its cookies and runs Cherry's own `electron/login.mjs` on them. |
| Media keys / MPRIS / SMTC | `navigator.mediaSession` (Cherry already uses it off Linux) → lock screen and Control Center |
| Tray, jump list, window controls, zoom, Discord, updater | no-ops (`desktop_platform` reports `other`, so no caption buttons) |
| Last.fm, data import, playlist image upload | throw "not available in Cherry for iOS yet" |

Background audio comes from `UIBackgroundModes: audio` in `Info.plist` and an
`AVAudioSession` set to `.playback` in `AppDelegate.swift`. Playback itself
stays Cherry's `<audio>` element.

Drift guards: `bridge/policy.test.ts` and `bridge/headers.test.ts` run the
TypeScript ports and Cherry's `electron/policy.mjs` / `network.mjs` on the same
inputs. They also check that `NetworkPolicy.swift` lists the same hosts. When
you bump the submodule, run `npm test` first.

## Build

### In GitHub Actions (the normal way)

1. Push this repo to GitHub. The workflow only exists once it is on the
   default branch.
2. Open **Actions → iOS unsigned build → Run workflow**.
3. When it finishes, download the artifact `Cherry-ios-unsigned-<n>`. It is a
   zip that contains `Cherry-unsigned.ipa`. Downloading artifacts needs a
   signed-in GitHub account.

The workflow runs `npm test`, builds Cherry's renderer, injects the bridge,
runs `cap sync ios`, builds with `xcodebuild` (`CODE_SIGNING_ALLOWED=NO`) and
zips `Payload/App.app` into the `.ipa`. If it fails, the `xcodebuild-log-<n>`
artifact holds the full log.

### Locally (Windows: web part and tests only)

```powershell
git submodule update --init
npm ci
$env:ELECTRON_SKIP_BINARY_DOWNLOAD = "1"; npm ci --prefix cherry
npm test
npm run build
npx cap sync ios
```

`npm run build` runs Cherry's `npm run build` inside `cherry/`. Then it copies
`cherry/dist` to `www/`, bundles `bridge/` into `www/cherry-ios-bridge.js` and
adds it to `index.html` before Cherry's module script. Xcode (macOS) is needed
only for the native build.

### Updating Cherry

```powershell
git -C cherry fetch --tags
git -C cherry checkout v2.4.2
npm ci --prefix cherry
npm test
git add cherry
```

## Install on the iPhone with SideStore

SideStore signs apps on the phone with a free Apple ID and refreshes them
there too, so after the one-time setup you don't need the PC. The SideStore
docs change often, so for setup follow the current guide at
<https://docs.sidestore.io>. In outline:

1. **One-time setup from the Windows PC.** Install SideStore with the tool the
   guide recommends for Windows (at the time of writing, iloader). You need
   the iPhone on USB, iTunes or Apple Devices for the drivers, and your Apple
   ID. This also creates the **pairing file** SideStore needs. It is made once
   from this PC and keeps working until you reset the phone, trust it again
   or update iOS in a way that invalidates it. If that happens, generate a
   new one from the PC.
2. Turn on **Developer Mode** (Settings → Privacy & Security → Developer Mode)
   and restart when iOS asks. Trust the developer profile under Settings →
   General → VPN & Device Management.
3. Install the VPN app SideStore uses for on-device signing (LocalDevVPN at
   the time of writing). SideStore needs it switched on while it installs or
   refreshes apps.
4. Copy `Cherry-unsigned.ipa` to the phone (AirDrop is not available from
   Windows; use iCloud Drive, OneDrive or similar into the Files app). In
   SideStore go to **My Apps → +**, pick the `.ipa`, and sign in with your
   Apple ID if asked.

Limits of a free Apple ID:

- **7 days:** apps signed with a free account expire after 7 days. Open
  SideStore (with the VPN on) and **Refresh All** before then. An expired
  app won't launch, but its data stays and a refresh brings it back.
  SideStore can also refresh in the background, and an iOS Shortcuts
  automation helps.
- **3 apps:** at most 3 sideloaded apps can be active at once, and SideStore
  itself is one of them, which leaves 2.
- **10 App IDs per 7 days:** each new app (or a changed bundle id) uses one.
  Reinstalling Cherry over itself does not.
- SideStore changes the bundle id (it appends your team id). Cherry's data
  stays as long as you update over the existing install instead of deleting
  it first.

To update Cherry, run the workflow again and install the new `.ipa` over the
old one in SideStore.

### AltStore instead (what is in use now)

AltStore (classic, with AltServer on the Windows PC) installs the same
unsigned `.ipa`: **My Apps → +** in AltStore. Setup and requirements are at
<https://faq.altstore.io>. The free Apple ID limits are the same (7 days,
3 apps including AltStore). The difference from SideStore is refreshing:
AltStore re-signs through AltServer, so the PC must be running AltServer on
the same Wi-Fi at least once every 7 days.

### Later: a paid developer account

With the Apple Developer Program (€99/year), apps last 365 days, the 3-app
limit goes away, and TestFlight becomes possible. The workflow could then
sign and upload builds itself, with the signing certificate and an App Store
Connect API key as repository secrets. The current workflow stays as it is
until then.

## Trying the PoC

1. Open Cherry. It starts on the welcome screen (anonymous browsing works).
2. Choose **Sign in** (welcome screen or Settings → Account). A sheet shows
   music.youtube.com. Sign in with Google there. When YouTube Music has
   loaded with your account, Cherry detects it within a few seconds, saves
   the session to the Keychain and closes the sheet.
3. Play a track, lock the phone. Audio should continue, and the lock screen
   should show title, artist, art and play/pause/next/previous.

If something fails, the most useful report is: the step, the message Cherry
showed, and whether the sign-in sheet loaded. Safari Web Inspector would show
console errors, but it needs a Mac.

## Known gaps

### Tried on an iPhone

First runs on an iPhone, 2026-12-13:

- **Works:** sign-in. Playback through `cherry-media://`. Playback goes on
  in the background and with the phone locked, and the next track starts by
  itself. The lock screen shows the right title, artist and art.
- **Fixed in the shell, not yet re-tested on the phone:**
  - The player's fullscreen button crashed the app. Element fullscreen is now
    off on iPhone (`CherryBridgeViewController.swift`), so the button shows
    Cherry's "Could not change fullscreen" error instead.
  - Sign-in once opened the YouTube Music app (a universal link). The sign-in
    sheet now loads such links itself (`LoginViewController.swift`).
- **Fixed in the shell, after the second run** (`bridge/mediaSession.ts`,
  not yet re-tested on the phone):
  - The lock screen sometimes showed ±seconds buttons. iOS swaps
    previous/next for skip buttons whenever `seekforward`/`seekbackward`
    handlers exist, and Cherry registers them for desktop media keys. The
    bridge now turns those two registrations into "no handler", so the
    track buttons stay.
  - Lock-screen art was low quality. Cherry sends `bestThumbnail(…, 512)`,
    which never upscales, and song lists often carry only 60–120 px
    thumbnails. The bridge rewrites Google image-CDN artwork to 1024 px
    (`=w1024-h1024`) as it is set. ytimg.com video stills are left alone.
- **Better fixed in Cherry later** (desktop would benefit too):
  - **Lock-screen controls disabled most of the time:** the cause is unknown.
    One contributor: after a minute of pause Cherry clears the OS media
    session on purpose (`PAUSE_CLEAR_MS` in `osStatus.ts`), which on a phone
    removes the lock-screen controls. That doesn't explain controls disabled
    while playing; re-check after the button fix above, then investigate with
    Safari Web Inspector on a Mac.
  - The art upscaling belongs in Cherry's `osStatus.ts` (`hiResThumbnail`),
    which would also sharpen the Windows and macOS media cards; the bridge
    tweak can then go.
  - The fullscreen button could be hidden when `document.fullscreenEnabled`
    is false, instead of showing an error.

**Known limits:**

- **Layout:** Cherry is a desktop layout (its desktop window is at least
  460 px wide). In iPhone portrait (about 390 px), expect a cramped or
  clipped UI. Landscape is roomier. Planned: a phone layout (navigation,
  player, safe areas) built in Cherry and switched on for iOS, sharing all
  of Cherry's services, rather than a fork of the renderer.
- **Google sign-in in a web view:** Google sometimes refuses sign-in in
  embedded browsers ("This browser or app may not be secure"). The sheet
  sends the phone's own Safari User-Agent to avoid that, but Google can still
  refuse, and passkeys may not be offered. There is no fallback yet. The
  idea is a paste-a-cookie field, or signing in through
  `ASWebAuthenticationSession` (but that does not expose cookies).
- **Formats:** for audio, Cherry tries progressive MP4 (itag 18, AAC) first,
  which iOS plays. Its fallbacks include WebM/Opus, which older iOS versions
  may not play in `<audio>`. HD video uses DASH via `MediaSource`, which
  iPhones lack (only `ManagedMediaSource`), so video falls back to the
  progressive file.
- **Desktop features:** Last.fm, Discord, tray, jump lists, the updater,
  data import and DevTools are stubbed. Their Settings sections still show,
  because hiding them would need Cherry changes.
- **Storage:** settings are in UserDefaults (plain text, like desktop's
  settings file). The YouTube session and Last.fm secrets are in the
  Keychain. Signing out removes the Keychain entry and the sign-in sheet's
  YouTube/Google cookies and site data.
- **Network:** Electron retries a read-only request once after a dropped
  connection. That retry was not ported. Error messages come from URLSession.
- iOS 16 is the deployment target, but Cherry's renderer is built for a
  recent Chromium (`target: chrome146`, Tailwind 4), so iOS 17 or later is
  the realistic minimum. iOS 18 or later is safest.

## Decisions

- **2026-12-13:** Capacitor rather than a home-screen web app. iOS blocks the
  YouTube requests in a browser (CORS) and stops audio in the background.
  Capacitor gives native HTTP, a custom URL scheme and the `audio`
  background mode.
- **2026-12-13:** A separate repo with Cherry as a submodule and **no Cherry
  edits**. The iOS build emulates `window.cherryDesktop` (the renderer's only
  dependency on its shell) instead of adding iOS branches to Cherry. The
  desktop app and its tests stay untouched, and updating Cherry is a
  submodule bump.
- **2026-12-13:** A native URLSession relay instead of CapacitorHttp.
  CapacitorHttp follows redirects without telling the page, so it could not
  re-check each redirect against the host allowlist the way
  `electron/network.mjs` does.
- **2026-12-13:** Serving `cherry-media://` natively instead of playing
  googlevideo URLs directly. The renderer stays unchanged, the desktop
  relay's headers and redirect checks are kept, and CORS keeps the audio
  readable.
- **2026-12-13:** Free sideloading (GitHub Actions unsigned `.ipa` + SideStore +
  free Apple ID) over EU alternative app stores or web distribution, which
  both need the €99/year Apple Developer Program.
