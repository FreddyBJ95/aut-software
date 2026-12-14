const scope = new URL(self.registration.scope);
const cachePrefix = 'interlock-test-simulator:' + scope.href + ':';
const release = 28;
const cacheName = cachePrefix + 'retirement-v' + release;
const entry = new URL('index.html', scope);
const launcher = new URL('opdater.html', scope);
const assets = [
  entry.href,
  launcher.href,
  ...['retirement.css', 'retirement.js', 'startup.js', 'icons/bechgate-mark.png', 'manifest.webmanifest', 'icons/apple-touch-icon.png',
    'icons/icon-192.png', 'icons/icon-512.png'].map(path => new URL(path, scope).href)
];
const assetUrls = new Set(assets);
const legacyCaches = new Set([
  cachePrefix + 'retirement-v27',
  ...Array.from({length: 5}, (_, index) => 'interlock-v' + (index + 1)),
  ...Array.from({length: release - 5}, (_, index) => cachePrefix + 'v' + (index + 5))
]);

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    const requests = assets.map(url => new Request(url, {cache: 'reload'}));
    await cache.addAll(requests);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => legacyCaches.has(key)).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  if (event.data === 'interlock-release') event.ports[0]?.postMessage({app: 'interlock', release});
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== scope.origin) return;

  let target = url.href;
  if (request.mode === 'navigate') {
    if (url.pathname === scope.pathname || url.pathname === entry.pathname) target = entry.href;
    else if (url.pathname === launcher.pathname) target = launcher.href;
    else return;
  }
  if (!assetUrls.has(target)) return;

  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    return (await cache.match(target)) || fetch(request);
  })());
});
