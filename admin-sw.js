/* ==========================================================================
   Service worker for the installable admin app.

   Registered from admin.html with { scope: './admin' }, so its scope is
   /store/admin - it can never control the storefront.

   Network-first: the panel always runs the freshest code when online, and
   still opens from the cache when not. Supabase calls are cross-origin and
   deliberately left alone (never cached).
   ========================================================================== */
const CACHE = 'store-admin-v2';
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
  // Navigations bypass the HTTP cache: a stale admin.html pins every asset
  // version behind it (the page asks for admin.js?v=84 forever), which is
  // exactly the stuck-at-an-old-version bug this worker must not cause.
  const request = event.request.mode === 'navigate'
    ? new Request(event.request, { cache: 'no-store' })
    : event.request;
  event.respondWith(
    fetch(request)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((cache) => cache.put(event.request, copy)).catch(() => {});
        return res;
      })
      // ignoreSearch so a cached ./admin.js still answers ./admin.js?v=75
      .catch(() => caches.match(event.request, { ignoreSearch: true }))
  );
});
