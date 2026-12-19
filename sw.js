/* TMPST 5K service worker — offline-first app shell. */
const VERSION = 'tmpst5k-v2';
const APP_SHELL = [
  './',
  './index.html',
  './css/style.css',
  './js/main.js',
  './js/game.js',
  './js/web.js',
  './js/effects.js',
  './js/audio.js',
  './vendor/three.module.js',
  './fonts/PressStart2P-Regular.ttf',
  './manifest.webmanifest',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  // Network-first with cache refresh + offline fallback.
  // (Cache-first would pin stale assets forever: the SW script bytes are
  // identical between deploys, so the browser never re-installs it.)
  event.respondWith(
    fetch(req).then((res) => {
      if (res && res.status === 200) {
        const clone = res.clone();
        caches.open(VERSION).then((cache) => cache.put(req, clone));
      }
      return res;
    }).catch(() =>
      caches.match(req).then((hit) =>
        hit || (req.mode === 'navigate' ? caches.match('./index.html') : undefined)
      )
    )
  );
});