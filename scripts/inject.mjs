/** Adds the iOS bridge to Cherry's built index.html: a classic script before
 *  the first module script (classic scripts run first, so `cherryDesktop`
 *  exists before the renderer starts), the iOS stylesheet, and a viewport that
 *  reaches under the notch so the stylesheet can place the app in the safe area. */
export function injectBridge(html) {
  if (html.includes('cherry-ios-bridge.js')) return html;
  const viewport = /<meta name="viewport"[^>]*>/;
  if (!viewport.test(html)) throw new Error('index.html has no viewport meta tag');
  const module = html.search(/<script type="module"/);
  if (module < 0) throw new Error('index.html has no module script');
  const tags = '<script src="/cherry-ios-bridge.js"></script>\n    <link rel="stylesheet" href="/cherry-ios.css">\n    ';
  return (html.slice(0, module) + tags + html.slice(module))
    .replace(viewport, '<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />');
}
