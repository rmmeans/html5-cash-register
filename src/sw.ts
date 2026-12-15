// Offline support: answer from the cache immediately, refresh the cache in the background.
// Updates skip the browser's HTTP cache, so a new version never gets stale files.
// __BUILD__ is replaced at build time so each deploy gets a fresh cache.
export {};
const sw = self as unknown as ServiceWorkerGlobalScope;

const CACHE = 'register-__BUILD__';
const ASSETS = ['./', './index.html', './app.js', './manifest.webmanifest', './icon-180.png', './icon-192.png', './icon-512.png', './bow.png', './flyer-bg.png'];

sw.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' })))).then(() => sw.skipWaiting()));
});

sw.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => sw.clients.claim()),
  );
});

sw.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(e.request, { ignoreSearch: true });
      // no-cache: always check with the server (GitHub Pages lets browsers reuse files for 10 minutes otherwise).
      const network = fetch(e.request, { cache: 'no-cache' })
        .then((res) => { if (res.ok) cache.put(e.request, res.clone()); return res; })
        .catch(() => null);
      if (cached) return cached;
      return (await network) ?? (await cache.match('./index.html')) ?? Response.error();
    }),
  );
});
