// Service worker: offline support and fast repeat visits.
const VERSION = 'v22';
const STATIC = `static-${VERSION}`;
const PAGES = `pages-${VERSION}`;
const IMAGES = `images-${VERSION}`;
const PRECACHE = [
  '/offline',
  `/styles.css?v=13`,
  `/app.js?v=13`,
  '/fonts/bricolage.woff2',
  '/fonts/albert-400.woff2',
  '/fonts/albert-600.woff2',
  '/icons/icon-192.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(STATIC).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => ![STATIC, PAGES, IMAGES].includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function trim(cacheName, max) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.startsWith('/admin')) return; // admin is always live

  // Pages: network first, fall back to the last copy, then the offline page.
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => {
          // no-store pages (one-time review links) stay off the device.
          if (res.ok && !/no-store/i.test(res.headers.get('cache-control') || '')) {
            const copy = res.clone();
            caches.open(PAGES).then((c) => c.put(req, copy)).then(() => trim(PAGES, 40));
          }
          return res;
        })
        .catch(async () => (await caches.match(req)) || (await caches.match('/offline'))),
    );
    return;
  }

  // Product images: cache first (keys are unique per upload).
  if (url.pathname.startsWith('/media/') || url.pathname.startsWith('/ph/')) {
    e.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(IMAGES).then((c) => c.put(req, copy)).then(() => trim(IMAGES, 300));
            }
            return res;
          }),
      ),
    );
    return;
  }

  // Static assets: serve from cache, refresh in the background.
  if (/\.(css|js|woff2|png|svg|ico)$/.test(url.pathname)) {
    e.respondWith(
      caches.open(STATIC).then(async (cache) => {
        const hit = await cache.match(req);
        const net = fetch(req)
          .then((res) => {
            if (res.ok) cache.put(req, res.clone());
            return res;
          })
          .catch(() => hit);
        return hit || net;
      }),
    );
  }
});
