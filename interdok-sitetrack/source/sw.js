const scope = new URL(self.registration.scope);
const cachePrefix = `interdok-sitetrack:${scope.pathname}:`;
const cacheName = `${cachePrefix}7`;
const indexPage = new URL('index.html', scope);
const appShell = new URL('./?v=3', scope).href;
const assets = new Set([
  appShell,
  'styles.css?v=3',
  'app.js?v=3',
  'storage.js?v=3',
  'startup.css',
  'startup.js',
  'app.webmanifest?v=3',
  'icons/bechgate-mark.png',
  'icons/sitetrack-192.png',
  'icons/sitetrack-512.png',
  'icons/sitetrack-maskable-512.png',
  'icons/sitetrack-apple.png'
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
