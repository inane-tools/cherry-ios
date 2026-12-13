// Builds www/ for Capacitor: Cherry's own renderer build (cherry/dist), unchanged,
// plus the iOS bridge script and a small stylesheet injected into index.html.
//
//   node scripts/build-web.mjs              build Cherry, then wrap it
//   node scripts/build-web.mjs --skip-cherry  reuse an existing cherry/dist
import { execSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { injectBridge } from './inject.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const cherry = join(root, 'cherry');
const www = join(root, 'www');

if (!existsSync(join(cherry, 'package.json'))) {
  throw new Error('cherry/ is empty. Run: git submodule update --init');
}
if (!process.argv.includes('--skip-cherry')) {
  execSync('npm run build', { cwd: cherry, stdio: 'inherit' });
}
if (!existsSync(join(cherry, 'dist', 'index.html'))) throw new Error('cherry/dist/index.html is missing');

rmSync(www, { recursive: true, force: true });
cpSync(join(cherry, 'dist'), www, { recursive: true });

await build({
  entryPoints: [join(root, 'bridge', 'index.ts')],
  outfile: join(www, 'cherry-ios-bridge.js'),
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'safari16',
  minify: true,
  legalComments: 'none',
});
cpSync(join(root, 'bridge', 'ios.css'), join(www, 'cherry-ios.css'));

const index = join(www, 'index.html');
writeFileSync(index, injectBridge(readFileSync(index, 'utf8')));
console.log('[cherry-ios] www/ ready');
