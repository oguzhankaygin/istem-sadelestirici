const CACHE_PREFIX = 'istem-sadelestirici-';
const CACHE_NAME = `${CACHE_PREFIX}v3`;
const SITE_FILES = [
  './', './index.html', './style.css', './app.js',
  './manifest.webmanifest', './ikon.svg', './sw.js',
  './lib/analyze.js', './lib/simplify.js', './lib/claude.js', './lib/library.js', './lib/example.js', './lib/dosya.js',
];
const PNG_FILES = ['./ikon-192.png', './ikon-512.png'];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(SITE_FILES);
    // The maintainer adds the PNG icons before publication.
    await Promise.all(PNG_FILES.map(async file => {
      const response = await fetch(file, { cache: 'reload' });
      if (response.ok) await cache.put(file, response);
      else if (response.status !== 404) throw new Error(`Simge yüklenemedi: ${file}`);
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      const response = await fetch(request);
      if (response.ok) {
        try { await cache.put(request, response.clone()); } catch { /* The network response is still usable. */ }
      }
      return response;
    } catch {
      return await cache.match(request, { ignoreSearch: true }) ?? Response.error();
    }
  })());
});
