# Cherry for iOS — notes for Claude

A Capacitor (v9, SPM) shell that runs Cherry's renderer on iPhone. Read
`docs/IOS.md` first: design, build, SideStore install, known gaps and the
decision log (add a dated line there when changing design).

- `cherry/` is the Cherry repo as a git submodule. **Never edit it here.**
  Changes Cherry needs go to the Cherry repo. Bump the submodule to a tag.
- `bridge/` is TypeScript: `window.cherryDesktop` for iOS. `commands.ts` is
  the iOS form of the `commands` table in `cherry/electron/main.mjs`.
  `policy.ts` and `headers.ts` are ports of node-only Cherry code, and their
  tests compare them with the originals.
- `ios/App/App/*.swift`: `CherryNativePlugin` (fetch, Keychain, sign-in),
  `MediaSchemeHandler` (`cherry-media://`), `NetworkPolicy` (same host list
  as `bridge/policy.ts`, checked by a test), `LoginViewController`.
  New Swift files must be added to `ios/App/App.xcodeproj/project.pbxproj`
  by hand (4 entries each), because this PC has no Xcode.
- Commands: `npm test`, `npm run typecheck`, `npm run build` (needs
  `npm ci --prefix cherry` with `ELECTRON_SKIP_BINARY_DOWNLOAD=1`),
  `npx cap sync ios`. The `.ipa` builds only in Actions
  (`.github/workflows/ios-unsigned.yml`, manual).
- This PC runs Windows: Swift cannot be compiled or run here. Say so when
  reporting.
- Command output goes to `logs/` (gitignored).
