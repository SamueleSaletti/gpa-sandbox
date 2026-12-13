const CACHE_NAME = 'libretto-pwa-v3';

const LOCAL_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './js/calc.js',
  './js/storage.js',
  './manifest.json',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
];

const CDN_ASSETS = [
  'https://cdn.tailwindcss.com',
  'https://unpkg.com/lucide@0.468.0/dist/umd/lucide.min.js',
  'https://cdn.jsdelivr.net/npm/chart.js@4.4.7/dist/chart.umd.min.js',
  'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap',
];

const ALLOWED_EXTERNAL_HOSTS = new Set([
  'cdn.tailwindcss.com',
  'unpkg.com',
  'cdn.jsdelivr.net',
  'fonts.googleapis.com',
  'fonts.gstatic.com',
]);

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      await cache.addAll(LOCAL_ASSETS);

      // Precache CDN libraries individually so redirects or opaque responses never block install
      await Promise.allSettled(
        CDN_ASSETS.map(async (url) => {
          try {
            const response = await fetch(url, { mode: 'cors', redirect: 'follow' });
            if (response && (response.ok || response.type === 'opaque')) {
              await cache.put(url, response);
              return;
            }
          } catch {
            // Retry no-cors opaque fetch if CORS headers are absent
          }
          try {
            const opaqueResponse = await fetch(url, { mode: 'no-cors', redirect: 'follow' });
            if (opaqueResponse) {
              await cache.put(url, opaqueResponse);
            }
          } catch {
            // Offline during install: runtime cache will still populate when online
          }
        })
      );
    })()
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  const isSameOrigin = url.origin === self.location.origin;
  const isAllowedCdn = ALLOWED_EXTERNAL_HOSTS.has(url.hostname);

  if (!isSameOrigin && !isAllowedCdn) return;

  // Navigation requests: serve cached app shell offline-first with background refresh
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        const cachedShell = (await cache.match('./index.html')) || (await cache.match('./'));
        try {
          const networkResponse = await fetch(request);
          if (networkResponse && networkResponse.ok) {
            cache.put('./index.html', networkResponse.clone());
          }
          return networkResponse;
        } catch {
          return cachedShell || Response.error();
        }
      })()
    );
    return;
  }

  // Assets & CDN scripts/fonts: Cache-first with Stale-While-Revalidate
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request);

      const networkPromise = fetch(request)
        .then((response) => {
          if (response && (response.status === 200 || response.type === 'opaque')) {
            cache.put(request, response.clone());
          }
          return response;
        })
        .catch(() => null);

      if (cached) {
        event.waitUntil(networkPromise);
        return cached;
      }

      const fresh = await networkPromise;
      return fresh || Response.error();
    })()
  );
});
