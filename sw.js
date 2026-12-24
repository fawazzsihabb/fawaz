// Dusk Stack service worker: makes the page installable and playable offline.
//
// Strategy: the page's own files are asked from the network first (always revalidated), so a new version shows up on
// the next launch without any cache-name bookkeeping. The saved copy answers when the phone is offline or the network
// is slow. The saved set is replaced only as a whole, so it is never half old and half new.

const CACHE = 'dusk-stack';
// Caches this app has used under earlier names. Other sites on the same github.io address share the cache storage,
// so nothing outside these prefixes is ever touched.
const OWN_PREFIXES = ['dusk-stack', 'thumb-break'];
const NETWORK_WAIT_MS = 3000;
const SLOW_MEMORY_MS = 15000;
const ROOT = new URL('./', self.location).href;   // the app's folder, e.g. https://user.github.io/fawaz/

// Everything the page needs to run, relative to this file. Every module must be listed: on the first visit they load
// before this worker is in charge. A listed file that does not exist stops the whole set from being saved.
const SHELL = [
  // <files>
  './',
  'css/dusk.css',
  'icons/apple-touch-icon.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'js/main.js',
  'js/render/effects.js',
  'js/render/index.js',
  'js/render/props/busstop.js',
  'js/render/props/finish.js',
  'js/render/props/gates.js',
  'js/render/props/hazards.js',
  'js/render/props/kit.js',
  'js/render/props/stack.js',
  'js/render/props/taxidoor.js',
  'js/render/props/weather.js',
  'js/render/rider.js',
  'js/render/road.js',
  'js/render/roadside.js',
  'js/render/shaderlib.js',
  'js/render/signs.js',
  'js/render/sky.js',
  'js/render/util.js',
  'js/render/vehicleArt.js',
  'js/render/vehicleGeo.js',
  'js/render/vehicles.js',
  'js/sim/bots.js',
  'js/sim/collide.js',
  'js/sim/constants.js',
  'js/sim/index.js',
  'js/sim/orders.js',
  'js/sim/rng.js',
  'js/sim/scoring.js',
  'js/sim/sim.js',
  'js/sim/stack.js',
  'js/sim/traffic.js',
  'js/sim/tunables.js',
  'js/sim/weather.js',
  'js/ui/audio.js',
  'js/ui/board.js',
  'js/ui/dom.js',
  'js/ui/haptics.js',
  'js/ui/hud.js',
  'js/ui/input.js',
  'js/ui/pause.js',
  'js/ui/result.js',
  'js/ui/settings.js',
  'js/ui/storage.js',
  'manifest.webmanifest',
  'vendor/three.module.min.js',
  // </files>
];

// One saved entry per file: no query string, no #game, and index.html is the same document as ./
function keyOf(address) {
  const url = new URL(address, ROOT);
  url.search = '';
  url.hash = '';
  return url.href === ROOT + 'index.html' ? ROOT : url.href;
}
const SHELL_KEYS = SHELL.map(keyOf);

// Fetch the whole set fresh and replace the saved set only when every file arrived.
let refreshing = null;
function refreshShell() {
  if (!refreshing) {
    refreshing = (async () => {
      const answers = await Promise.all(SHELL.map((u) => fetch(new Request(u, { cache: 'no-cache' }))));
      if (!answers.every((r) => r.status === 200 && r.type === 'basic')) throw new Error('shell incomplete');
      const cache = await caches.open(CACHE);
      await Promise.all(answers.map((r, i) => cache.put(SHELL_KEYS[i], r)));
    })().finally(() => { refreshing = null; });
  }
  return refreshing;
}

self.addEventListener('install', (event) => {
  event.waitUntil(refreshShell().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys
        .filter((k) => k !== CACHE && OWN_PREFIXES.some((p) => k.startsWith(p)))
        .map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// The saved copy of a page file. With shellFallback, an unknown address that is being opened as a page gets the app itself.
async function saved(request, shellFallback) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(keyOf(request.url));
  if (hit) return hit;
  if (shellFallback && request.mode === 'navigate') {
    // Only an address directly in the app folder can show the page as is; deeper ones would break its relative links.
    const rest = new URL(request.url).pathname.slice(new URL(ROOT).pathname.length);
    return rest.includes('/') ? Response.redirect(ROOT) : cache.match(ROOT);
  }
  return undefined;
}

let slowUntil = 0;   // after one slow or failed answer, stop waiting on the network for a while

async function networkFirst(event) {
  const request = event.request;
  const fromNetwork = fetch(request, { cache: 'no-cache' });
  if (Date.now() < slowUntil) {
    const copy = await saved(request, true);
    if (copy) { fromNetwork.catch(() => {}); return copy; }
  }

  const slow = new Promise((resolve) => setTimeout(resolve, NETWORK_WAIT_MS, 'slow'));
  try {
    const first = await Promise.race([fromNetwork, slow]);
    if (first !== 'slow') {
      if (first.ok || first.type === 'opaqueredirect') {
        if (request.mode === 'navigate' && first.ok) {
          event.waitUntil(refreshShell().catch(() => {}));   // the page opened online: bring the saved set up to date
        } else if (first.status === 200 && first.type === 'basic' && !SHELL_KEYS.includes(keyOf(request.url))) {
          const copy = first.clone();   // a file the list above does not know: keep it anyway
          event.waitUntil(caches.open(CACHE).then((cache) => cache.put(keyOf(request.url), copy)).catch(() => {}));
        }
        return first;
      }
      return (await saved(request, false)) || first;   // a server error: prefer a working saved copy
    }
    slowUntil = Date.now() + SLOW_MEMORY_MS;
    const copy = await saved(request, true);
    if (copy) { fromNetwork.catch(() => {}); return copy; }   // slow network: play from the saved copy
    return await fromNetwork;                                  // nothing saved yet: keep waiting
  } catch (err) {
    slowUntil = Date.now() + SLOW_MEMORY_MS;
    const copy = await saved(request, true);
    if (copy) return copy;
    throw err;
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('range')) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.href.startsWith(ROOT)) return;   // not one of this app's files
  event.respondWith(networkFirst(event));
});
