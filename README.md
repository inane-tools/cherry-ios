# Cherry for iOS

A proof-of-concept iPhone build of [Cherry](https://github.com/inane-tools/cherry),
the desktop YouTube Music client. It wraps Cherry's unchanged Svelte renderer
(the `cherry/` submodule) in Capacitor. It is built as an unsigned `.ipa` on
GitHub Actions and sideloaded with SideStore and a free Apple ID.

**Status (2026-12-13):** builds, not yet run on a phone. The first Actions run
(#1) compiled the Swift code and produced an unsigned `.ipa` (13.7 MB), and
the 79 bridge tests pass. Nothing has been tried on an iPhone yet.

Everything else is in [docs/IOS.md](docs/IOS.md): how it works, how to build,
how to install with SideStore, and the known gaps.

```powershell
git clone --recurse-submodules <this repo>
npm ci
$env:ELECTRON_SKIP_BINARY_DOWNLOAD = "1"; npm ci --prefix cherry
npm test
npm run build
```
