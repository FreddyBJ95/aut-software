const scope = new URL(self.registration.scope);
const cachePrefix = `interdok-sitetrack:${scope.pathname}:`;
const cacheName = `${cachePrefix}18`;
const indexPage = new URL('index.html', scope);
const appShell = new URL('./?v=12', scope).href;
const assets = new Set([
  appShell,
  'styles.css?v=12',
  'app.js?v=12',
  'storage.js?v=12', 'photos.js?v=12', 'combine.js?v=12', 'team.js?v=12',
  'sharing.js?v=12', 'quick.js', 'transfer.js', 'vendor/qr.js', 'vendor/qr-decode.js', 'vendor/qr-LICENSE.txt',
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
  // Only the encrypted transfer endpoint goes online. Never cache its traffic.
  const share = scope.hostname === 'freddybj95.github.io'
    ? 'https://interdok-sitetrack.frederikbj1995.chatgpt.site/api/quick-share'
    : scope.origin + '/api/quick-share';
  if (request.method === 'POST' && url.href === share) return;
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
