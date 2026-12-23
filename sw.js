// Thumb Break service worker: makes the page installable and playable offline.
//
// Strategy: the page's own files are asked from the network first (always revalidated), so a new version shows up on
// the next launch without any cache-name bookkeeping. The saved copy answers when the phone is offline or the network
// is slow. The saved set is replaced only as a whole, so it is never half old and half new.
// Fonts come from Google's servers and never change for a given address, so they are served from the saved copy first.

const CACHE = 'thumb-break';
const FONT_CACHE = 'thumb-break-fonts';
const NETWORK_WAIT_MS = 3000;
const SLOW_MEMORY_MS = 15000;
const ROOT = new URL('./', self.location).href;   // the app's folder, e.g. https://user.github.io/fawaz/

// Everything the page needs to run, relative to this file.
const SHELL = [
  './',
  'manifest.webmanifest',
  'css/arcade.css',
  'js/app.js',
  'js/kit.js',
  'js/games/registry.js',
  'js/games/loftline.js',
  'js/games/unstamp.js',
  'js/games/lash.js',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png',
];

const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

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
      // Only this app's own old caches: other sites on the same github.io address share the cache storage.
      .then((keys) => Promise.all(keys
        .filter((k) => k.startsWith('thumb-break') && k !== CACHE && k !== FONT_CACHE)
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

async function fontFirst(request) {
  const cache = await caches.open(FONT_CACHE);
  const hit = await cache.match(request.url);
  if (hit) return hit;
  // Ask in 'cors' mode (both Google hosts allow it) so the status is readable and nothing opaque is ever saved.
  const response = await fetch(request.url, { mode: 'cors', credentials: 'omit' });
  if (response.ok) cache.put(request.url, response.clone()).catch(() => {});
  return response;
}

// Save one font address. For the Google Fonts stylesheet, also save the Latin font files it points to: on the very
// first visit they load before this worker is in charge, and the first offline launch should still have them.
async function saveFont(cache, address, followCss) {
  const url = new URL(address);
  if (!FONT_HOSTS.includes(url.hostname)) return;
  let response = await cache.match(address);
  if (!response) {
    response = await fetch(address, { mode: 'cors', credentials: 'omit' });
    if (!response.ok) return;
    await cache.put(address, response.clone());
  }
  if (!followCss || url.hostname !== 'fonts.googleapis.com' || response.type === 'opaque') return;
  const css = await response.text();
  const files = new Set();
  const latin = /\/\*\s*latin\s*\*\/[^}]*?url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/g;
  for (let m = latin.exec(css); m; m = latin.exec(css)) files.add(m[1]);
  await Promise.all([...files].slice(0, 12).map((file) => saveFont(cache, file, false).catch(() => {})));
}

// The page reports the font addresses it loaded before this worker took control.
self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || data.type !== 'save-fonts' || !Array.isArray(data.urls)) return;
  event.waitUntil(caches.open(FONT_CACHE).then((cache) =>
    Promise.all(data.urls.slice(0, 24).map((u) => saveFont(cache, String(u), true).catch(() => {})))));
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('range')) return;
  const url = new URL(request.url);
  if (url.origin === self.location.origin) {
    if (!url.href.startsWith(ROOT)) return;   // outside this app's folder
    event.respondWith(networkFirst(event));
  } else if (FONT_HOSTS.includes(url.hostname)) {
    event.respondWith(fontFirst(request).catch(() => fetch(request)));
  }
});
