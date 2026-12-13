// Loaded as a classic script before Cherry's module bundle (scripts/build-web.mjs
// injects it), so `window.cherryDesktop` exists by the time the renderer asks.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import { createBridge, createCommands } from './commands';
import { preferTrackButtons, sharperArtwork } from './mediaSession';
import type { CherryNativePlugin, KeyValueStore } from './native';

declare global { interface Window { cherryDesktop?: unknown } }

const prefs: KeyValueStore = {
  get: async key => (await Preferences.get({ key })).value,
  set: (key, value) => Preferences.set({ key, value }),
  remove: key => Preferences.remove({ key }),
};

if (Capacitor.getPlatform() === 'ios') {
  const native = registerPlugin<CherryNativePlugin>('CherryNative');
  window.cherryDesktop = Object.freeze(createBridge(createCommands({ native, prefs, reload: () => location.reload() })));
  document.documentElement.classList.add('cherry-ios');
  if ('mediaSession' in navigator) {
    preferTrackButtons(navigator.mediaSession);
    sharperArtwork(navigator.mediaSession as unknown as Parameters<typeof sharperArtwork>[0]);
  }
}
