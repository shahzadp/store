/* ==========================================================================
   Service worker for the installable admin app.

   Registered from admin.html with { scope: './admin' }, so its scope is
   /store/admin - it can never control the storefront.

   Network-first: the panel always runs the freshest code when online, and
   still opens from the cache when not. Supabase calls are cross-origin and
   deliberately left alone (never cached).
   ========================================================================== */
const CACHE = 'store-admin-v1';
const ASSETS = [
  './admin.html',
  './admin.css',
  './supabase-config.js',
  './db.js',
  './common.js',
  './search.js',
  './admin.js',
  './vendor/sql-wasm.js',
  './vendor/sql-wasm.wasm',
  './admin-manifest.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((cache) => cache.put(event.request, copy)).catch(() => {});
        return res;
      })
      // ignoreSearch so a cached ./admin.js still answers ./admin.js?v=75
      .catch(() => caches.match(event.request, { ignoreSearch: true }))
  );
});
