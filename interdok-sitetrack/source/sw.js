const scope = new URL(self.registration.scope);
const cachePrefix = `interdok-sitetrack:${scope.pathname}:`;
const cacheName = `${cachePrefix}24`;
const indexPage = new URL('index.html', scope);
const appShell = new URL('./?v=18', scope).href;
const assets = new Set([
  appShell,
  'styles.css?v=18', 'report.css?v=13', 'report.js?v=13',
  'app.js?v=18',
  'storage.js?v=12', 'photos.js?v=12', 'combine.js?v=12', 'team.js?v=16',
  'sharing.js?v=18', 'wifi.js?v=18', 'wifi-link.js?v=18', 'wifi-transfer.js', 'qr-tools.js?v=18', 'tag-qr.js', 'transfer.js', 'vendor/qr.js', 'vendor/qr-decode.js', 'vendor/qr-LICENSE.txt',
  'startup.css',
  'startup.js',
  'drawing.js?v=12',
  'startup-sitetrack.webp',
  'app.webmanifest?v=8', 'app.nb.webmanifest?v=12', 'i18n.js?v=12',
  'icons/bechgate-mark.png',
  'icons/sitetrack-192-v2.png',
  'icons/sitetrack-512-v2.png',
  'icons/sitetrack-maskable-512-v2.png',
  'icons/sitetrack-apple-v2.png'
].map(path => new URL(path, scope).href));

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll([...assets].map(url => new Request(url, { cache: 'reload', redirect: 'error' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const previous = (await caches.keys()).filter(name => name.startsWith(cachePrefix) && name !== cacheName);
    await Promise.all(previous.map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (url.protocol === 'blob:' || url.protocol === 'data:') return;
  // Project sharing stays local. Reject every request outside the offline app.
  const isAppNavigation = request.mode === 'navigate' && url.origin === scope.origin &&
    (url.pathname === scope.pathname || url.pathname === indexPage.pathname);
  // Hosted sites can redirect /index.html. Cache the canonical document
  // so the response can also satisfy direct navigations while offline.
  const cacheKey = isAppNavigation ? appShell : url.href;
  if (request.method !== 'GET' || !assets.has(cacheKey)) {
    event.respondWith(Response.error());
    return;
  }

  event.respondWith((async () => {
    const cached = await (await caches.open(cacheName)).match(cacheKey);
    return cached ?? Response.error();
  })());
});
