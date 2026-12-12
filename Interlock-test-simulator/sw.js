const scope = new URL(self.registration.scope);
const cachePrefix = `interlock-test-simulator:${scope.href}:`;
const release = 25;
const cacheName = cachePrefix + 'v' + release;
const legacyCache = /^interlock-v[1-5]$/;
const indexUrl = new URL('index.html', scope);
const assets = [
  'index.html',
  'styles.css?v=23',
  'app.js?v=25',
  'catalog.css?v=23',
  'instrument-tool.css?v=23',
  'instrument-tool.js?v=23',
  'instrument-tool-frame.html',
  'catalog.js',
  'catalog-ui.js',
  'catalog-status.js',
  'sequence-workflow.js',
  'action-list.js',
  'core.js',
  'limits.js',
  'rtd.js',
  'opdater.html',
  'i18n.js',
  'project.js',
  'project-report.js',
  'project-report-settings.js',
  'report-branding.js',
  'value-checks.js',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
  'icons/bechgate-mark.png',
  '../instrumentvaerktoj/index.html',
  '../instrumentvaerktoj/style.css?v=2',
  '../instrumentvaerktoj/app.mjs?interlock=23',
  '../instrumentvaerktoj/model.mjs',
  '../instrumentvaerktoj/language.mjs',
  '../instrumentvaerktoj/icon-192.png'
];
const assetUrls = new Set(assets.map(path => new URL(path, scope).href));

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    // Precache a fresh, complete release before the previous worker can retire.
    const requests = [...assetUrls].map(url => new Request(url, { cache: 'reload' }));
    await cache.addAll(requests);
    await self.skipWaiting();
  })());
});

self.addEventListener('message', event => {
  if (event.data === 'interlock-release' && event.ports[0]) {
    event.ports[0].postMessage({app: 'interlock', release});
  }
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    const outdated = keys.filter(key =>
      key !== cacheName && (key.startsWith(cachePrefix) || legacyCache.test(key))
    );
    await Promise.all(outdated.map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== scope.origin) return;
  // The embedded tool uses allowlisted sibling assets. Its standalone page handles its own navigations.
  if (request.mode === 'navigate' && !url.pathname.startsWith(scope.pathname)) return;

  const isAppEntry = request.mode === 'navigate' &&
    (url.pathname === scope.pathname || url.pathname === indexUrl.pathname);
  if (!isAppEntry && !assetUrls.has(url.href)) return;

  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    if (url.pathname === new URL('opdater.html', scope).pathname) {
      try {
        const response = await fetch(new Request(request, { cache: 'no-store' }));
        if (response.ok) return response;
      } catch { /* Take the offline copy below. */ }
    }
    const cached = await cache.match(isAppEntry ? indexUrl.href : request);
    return cached || fetch(request);
  })());
});
