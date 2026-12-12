/* Timeline service worker — hand-written, no library.
 *
 * WHAT IT DOES, BY URL:
 *   /_next/static/*  cache-first. Content-hashed and immutable, so a cached copy
 *                    is always the right one.
 *   /data/*          stale-while-revalidate. Answer from the cache at once, fetch
 *                    a fresh copy behind it (bypassing the HTTP cache, so a
 *                    deploy's new data is seen on the next load, not an hour on).
 *   navigations      network-first, the last good HTML of "/" as the offline
 *                    fallback (and after 4 s on a stalled network).
 *   /ingest/*        never touched: PostHog through our rewrite. Nor anything
 *                    cross-origin, non-GET, or not listed above.
 *
 * VERSION. Registered as /sw.js?v=<build>, so every deploy is a new worker:
 * it installs, skips waiting, claims the open pages and deletes every cache
 * that does not carry its version. Registration: src/sw-register.ts.
 */
const VERSION = new URL(self.location.href).searchParams.get('v') || 'dev';
const STATIC = `tl-static-${VERSION}`;
const DATA = `tl-data-${VERSION}`;
const PAGES = `tl-pages-${VERSION}`;
const KEEP = new Set([STATIC, DATA, PAGES]);

// The data the default view (the timeline) reads at boot. Precached so a
// reader who visited once can reopen the app offline. Usually a free copy:
// the page has just fetched these, so they come out of the HTTP cache.
const CORE_DATA = [
  '/data/datasets.json', '/data/lanes.json', '/data/polities.json', '/data/relations.json',
  '/data/children.json', '/data/thumbs.json', '/data/map-polities.json',
];

async function precache() {
  // The shell: "/" and every hashed asset it names. The first visit's page loaded
  // before this worker existed, so nothing it fetched went through us.
  try {
    const res = await fetch('/', { cache: 'no-cache' });
    if (res.ok) {
      const html = await res.clone().text();
      await (await caches.open(PAGES)).put('/', res);
      const assets = [...new Set(html.match(/\/_next\/static\/[^"'\s)\\]+/g) || [])];
      const sc = await caches.open(STATIC);
      await Promise.all(assets.map(u => sc.add(u).catch(() => {})));
    }
  } catch { /* offline install: the fetch handler fills the caches as we go */ }
  const dc = await caches.open(DATA);
  await Promise.all(CORE_DATA.map(u => dc.add(u).catch(() => {})));
}

self.addEventListener('install', e => {
  e.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('tl-') && !KEEP.has(k)) await caches.delete(k);
    await self.clients.claim();
  })());
});

async function cacheFirst(req) {
  const hit = await caches.match(req, { cacheName: STATIC });
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) (await caches.open(STATIC)).put(req, res.clone());
  return res;
}

async function staleWhileRevalidate(e) {
  const req = e.request;
  const cache = await caches.open(DATA);
  const hit = await cache.match(req);
  const fresh = fetch(req, { cache: 'no-cache' }).then(res => {
    if (res.ok) return cache.put(req, res.clone()).then(() => res);
    return res;
  });
  if (hit) {
    e.waitUntil(fresh.catch(() => {}));
    return hit;
  }
  return fresh;
}

async function networkFirst(e) {
  const url = new URL(e.request.url);
  const cache = await caches.open(PAGES);
  const cached = url.pathname === '/' ? await cache.match('/') : undefined;
  const net = fetch(e.request).then(res => {
    if (res.ok && url.pathname === '/') e.waitUntil(cache.put('/', res.clone()));
    return res;
  });
  if (!cached) return net;
  // A stalled phone network should not hold the app hostage when a copy exists.
  const timeout = new Promise(r => setTimeout(() => r(cached), 4000));
  return Promise.race([net.catch(() => cached), timeout]);
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/ingest/')) return;          // analytics: always the network
  if (url.pathname.startsWith('/_next/static/')) { e.respondWith(cacheFirst(req)); return; }
  if (url.pathname.startsWith('/data/')) { e.respondWith(staleWhileRevalidate(e)); return; }
  if (req.mode === 'navigate') { e.respondWith(networkFirst(e)); return; }
});
