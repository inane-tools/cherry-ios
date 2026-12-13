# Cherry for iOS

A proof-of-concept iPhone build of [Cherry](https://github.com/inane-tools/cherry),
the desktop YouTube Music client. It wraps Cherry's unchanged Svelte renderer
(the `cherry/` submodule) in Capacitor. It is built as an unsigned `.ipa` on
GitHub Actions and sideloaded with SideStore and a free Apple ID.

**Status (2026-12-13):** runs on an iPhone. Sign-in and background /
lock-screen playback work. Lock-screen controls and art need fixes in Cherry,
and the UI is still Cherry's desktop layout. Details in
[docs/IOS.md](docs/IOS.md#tried-on-an-iphone).

Everything else is in [docs/IOS.md](docs/IOS.md): how it works, how to build,
how to install with SideStore, and the known gaps.

```powershell
git clone --recurse-submodules <this repo>
npm ci
$env:ELECTRON_SKIP_BINARY_DOWNLOAD = "1"; npm ci --prefix cherry
npm test
npm run build
```
