'use strict';

const appScope = new URL(self.registration.scope);
const cachePrefix = 'tracedok:' + appScope.href + ':';
const cacheName = cachePrefix + 'v1';
const files = [
  './index.html',
  './core.js',
  './report.js',
  './sampling-core.js',
  './sampling-report.js',
  './sampling-editor.js',
  './app.js',
  './pwa.js',
  './style.css',
  './workbench.css',
  './sampling.css',
  './report.css',
  './probe.svg',
  './brand/mark.png',
  './manifest.webmanifest'
];
const assetUrls = files.map(file => new URL(file, appScope).href);
const allowedUrls = new Set(assetUrls);
const indexUrl = new URL('./index.html', appScope).href;

function assetKey(address) {
  const url = new URL(address);
  if (url.origin !== appScope.origin) return null;
  url.search = '';
  url.hash = '';
  if (url.href === appScope.href) return indexUrl;
  return allowedUrls.has(url.href) ? url.href : null;
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll(assetUrls.map(url => new Request(url, {
      cache: 'reload',
      credentials: 'same-origin',
      redirect: 'error'
    })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith(cachePrefix) && name !== cacheName)
      .map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

async function networkFirst(request, key) {
  let networkResponse;
  try {
    networkResponse = await fetch(request, {cache: 'no-cache'});
    if (networkResponse.ok) {
      if (networkResponse.status === 200 && networkResponse.type === 'basic' && assetKey(networkResponse.url) === key) {
        await caches.open(cacheName).then(cache => cache.put(key, networkResponse.clone())).catch(() => {
          // Keep serving the live response when the browser cannot update its cache.
        });
      }
      return networkResponse;
    }
  } catch {
    // An offline request can use the previously downloaded app files.
  }
  const cached = await caches.open(cacheName).then(cache => cache.match(key)).catch(() => null);
  return cached || networkResponse || Response.error();
}

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const key = assetKey(event.request.url);
  if (key) event.respondWith(networkFirst(event.request, key));
});
