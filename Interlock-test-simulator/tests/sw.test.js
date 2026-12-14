import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const scope = 'https://example.test/aut-software/Interlock-test-simulator/';
const prefix = 'interlock-test-simulator:' + scope + ':';
const cacheName = prefix + 'retirement-v28';
const assets = [
  'index.html', 'opdater.html', 'retirement.css', 'retirement.js', 'startup.js', 'icons/bechgate-mark.png', 'manifest.webmanifest',
  'icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png'
];
const source = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');

function startWorker(cacheKeys = []) {
  const routes = new Map();
  const precached = new Map();
  const removed = [];
  let skipWaiting = false;
  let claimed = false;
  const self = {
    registration: {scope},
    addEventListener: (type, handler) => routes.set(type, handler),
    skipWaiting: async () => { skipWaiting = true; },
    clients: {claim: async () => { claimed = true; }}
  };
  const caches = {
    async open(key) {
      assert.equal(key, cacheName);
      return {
        async addAll(requests) {
          for (const request of requests) precached.set(request.url, {url:request.url, cache:request.cache});
        },
        async match(url) { return precached.get(url); }
      };
    },
    keys: async () => cacheKeys,
    delete: async key => { removed.push(key); }
  };
  vm.runInNewContext(source, {
    self, caches, URL, Request,
    fetch: async request => { throw new Error('Offline: ' + request.url); }
  });

  return {
    routes, precached, removed,
    get skipped() { return skipWaiting; },
    get claimed() { return claimed; },
    lifecycle(type) {
      return new Promise((resolve, reject) => routes.get(type)({
        waitUntil: promise => promise.then(resolve, reject)
      }));
    },
    request(url, options = {}) {
      let response;
      routes.get('fetch')({
        request: {url: new URL(url, scope).href, method: 'GET', ...options},
        respondWith: promise => { response = promise; }
      });
      return response;
    }
  };
}

test('retirement removes only the exact known Interlock caches on its own scope', async () => {
  const previous = [
    prefix + 'retirement-v27',
    ...Array.from({length: 5}, (_, i) => 'interlock-v' + (i + 1)),
    ...Array.from({length: 23}, (_, i) => prefix + 'v' + (i + 5))
  ];
  const keep = [
    cacheName, 'pipe-bend-v45', 'aut-software-instrumentvaerktoj-v2', 'interlock-v50',
    prefix + 'v25-other', prefix + 'v28',
    'interlock-test-simulator:https://example.test/another-scope/:v25'
  ];
  const worker = startWorker([...previous, ...keep]);
  await worker.lifecycle('activate');
  assert.deepEqual(worker.removed, previous);
  assert.equal(worker.claimed, true);
});

test('both retirement entry points and their UI are available offline', async () => {
  const worker = startWorker();
  await worker.lifecycle('install');
  assert.deepEqual([...worker.precached.keys()], assets.map(asset => new URL(asset, scope).href));
  assert.equal(worker.skipped, true);
  for (const asset of assets) {
    const path = new URL('../' + asset, import.meta.url);
    assert.ok(readFileSync(path).length > 0);
    assert.equal((await worker.request(asset)).cache, 'reload');
  }
  for (const [route, expected] of [['?opened=pwa#test', 'index.html'], ['index.html', 'index.html'], ['opdater.html?old=25', 'opdater.html']]) {
    assert.equal((await worker.request(route, {mode: 'navigate'})).url, scope + expected);
    const page = readFileSync(new URL('../' + expected, import.meta.url), 'utf8');
    assert.match(page, /id="startupScreen"/);
    assert.match(page, /Kontakt Frederik Brøbech Jensen/);
    assert.doesNotMatch(page, /href="https:\/\/interdok\.bechgate\.com\/interdok\/"/);
    assert.match(page, /src="\.\/retirement\.js"/);
    assert.match(page, /id="exportPlan"/);
    assert.match(page, /id="exportStandalone"/);
    assert.doesNotMatch(page, /src="\.\/?app\.js/);
  }
});

test('retirement does not intercept sibling, legacy runtime, external or non-GET requests', async () => {
  const worker = startWorker();
  await worker.lifecycle('install');
  for (const target of ['../Pipe-bend/index.html', '../instrumentvaerktoj/app.mjs?interlock=23',
    'app.js?v=25', 'https://interdok.bechgate.com/interdok/']) {
    assert.equal(worker.request(target), undefined);
    assert.equal(worker.request(target, {mode:'navigate'}), undefined);
  }
  assert.equal(worker.request('index.html', {method:'POST'}), undefined);
});

test('legacy updaters can confirm the retirement worker release', () => {
  const worker = startWorker();
  let answer;
  worker.routes.get('message')({
    data: 'interlock-release',
    ports: [{postMessage(data) { answer = data; }}]
  });
  assert.equal(answer.app, 'interlock');
  assert.equal(answer.release, 28);
});
