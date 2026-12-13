import { describe, expect, it } from 'vitest';
import { injectBridge } from './inject.mjs';

const BUILT = `<!doctype html>
<html><head>
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <script type="module" crossorigin src="/assets/index-abc.js"></script>
    <link rel="stylesheet" crossorigin href="/assets/index-abc.css">
</head><body><div id="app"></div></body></html>`;

describe('injectBridge', () => {
  it('loads the bridge before the module bundle', () => {
    const html = injectBridge(BUILT);
    const bridge = html.indexOf('<script src="/cherry-ios-bridge.js"></script>');
    expect(bridge).toBeGreaterThan(0);
    expect(bridge).toBeLessThan(html.indexOf('<script type="module"'));
    expect(html).toContain('<link rel="stylesheet" href="/cherry-ios.css">');
    expect(html).toContain('viewport-fit=cover');
  });
  it('is idempotent', () => {
    const once = injectBridge(BUILT);
    expect(injectBridge(once)).toBe(once);
  });
  it('fails loudly when Cherry changes its index.html shape', () => {
    expect(() => injectBridge('<html><head></head></html>')).toThrow();
  });
});
