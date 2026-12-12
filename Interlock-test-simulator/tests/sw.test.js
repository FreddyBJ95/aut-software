import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const scope = 'https://example.test/aut-software/Interlock-test-simulator/';
const cachePrefix = `interlock-test-simulator:${scope}:`;
const source = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
const releaseEntryAssets = [
  'styles.css?v=23', 'app.js?v=25', 'catalog.css?v=23', 'instrument-tool.css?v=23', 'instrument-tool.js?v=23'
];
const sharedToolAssets = [
  '../instrumentvaerktoj/index.html',
  '../instrumentvaerktoj/style.css?v=2',
  '../instrumentvaerktoj/app.mjs?interlock=23',
  '../instrumentvaerktoj/model.mjs',
  '../instrumentvaerktoj/language.mjs',
  '../instrumentvaerktoj/icon-192.png'
];
const releaseAssets = [
  ...releaseEntryAssets,
  ...sharedToolAssets,
  'instrument-tool-frame.html',
  'icons/bechgate-mark.png',
  'catalog.js',
  'catalog-ui.js',
  'catalog-status.js',
  'sequence-workflow.js',
  'action-list.js',
  'core.js',
  'rtd.js',
  'limits.js',
  'opdater.html',
  'project.js',
  'project-report.js',
  'project-report-settings.js',
  'report-branding.js',
  'value-checks.js',
  'i18n.js'
];

function startWorker(cacheKeys = []) {
  const handlers = new Map();
  const deleted = [];
  const precached = new Map();
  const opened = new Set();
  let claimed = false;
  let skipped = false;

  runInNewContext(source, {
    URL,
    Request,
    fetch: async () => { throw new TypeError('Offline'); },
    self: {
      registration: { scope },
      skipWaiting: async () => {
        for (const path of releaseAssets) assert.ok(precached.has(new URL(path, scope).href), path);
        skipped = true;
      },
      clients: { claim: async () => { claimed = true; } },
      addEventListener: (type, handler) => handlers.set(type, handler)
    },
    caches: {
      keys: async () => cacheKeys,
      delete: async key => { deleted.push(key); },
      open: async name => {
        opened.add(name);
        return {
          addAll: async requests => {
            for (const request of requests) precached.set(request.url, request);
          },
          match: async key => precached.get(typeof key === 'string' ? key : key.url)
        };
      }
    }
  });

  return {
    lifecycle(type) {
      let pending;
      handlers.get(type)({ waitUntil: promise => { pending = promise; } });
      return pending;
    },
    request(url, { method = 'GET', mode = 'same-origin' } = {}) {
      let response;
      handlers.get('fetch')({
        request: { url, method, mode },
        respondWith: promise => { response = promise; }
      });
      return response;
    },
    message: (data, ports) => handlers.get("message")({ data, ports }),
    get skipped() { return skipped; },
    deleted,
    precached,
    opened,
    get claimed() { return claimed; }
  };
}

test('updating Interlock removes only its old cache entries', async () => {
  const olderReleases = [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24].map(release => `${cachePrefix}v${release}`);
  const worker = startWorker([
    'pipe-bend-v45',
    'another-app',
    'interlock-v5',
    'interlock-other-app',
    'interlock-test-simulator:https://example.test/another-scope/:v5',
    ...olderReleases,
    `${cachePrefix}v25`
  ]);

  await worker.lifecycle('activate');

  assert.deepEqual(worker.deleted, ['interlock-v5', ...olderReleases]);
  assert.equal(worker.claimed, true);
});

test('precache serves the app and its scripts offline under the Pages subpath', async () => {
  const worker = startWorker();
  await worker.lifecycle('install');

  const appShell = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const entryAssets = [...appShell.matchAll(/(?:href|src)="((?:styles\.css|catalog\.css|app\.js|instrument-tool\.(?:css|js))\?v=\d+)"/g)]
    .map(([, path]) => path);
  assert.deepEqual(entryAssets.sort(), [...releaseEntryAssets].sort());

  const index = await worker.request(`${scope}?from=homescreen`, { mode: 'navigate' });
  assert.equal(index.url, `${scope}index.html`);
  for (const asset of releaseAssets) {
    const request = await worker.request(new URL(asset, scope).href);
    assert.equal(request.cache, 'reload');
  }
  assert.deepEqual([...worker.opened], [`${cachePrefix}v25`]);
  assert.equal(worker.skipped,true);
});

test('the instrument popup can load offline without intercepting the standalone tool', async () => {
  const worker = startWorker();
  await worker.lifecycle('install');

  const frame = await worker.request(`${scope}instrument-tool-frame.html`, { mode: 'navigate' });
  assert.equal(frame.url, `${scope}instrument-tool-frame.html`);
  for (const asset of sharedToolAssets) {
    const url = new URL(asset, scope).href;
    assert.equal((await worker.request(url)).url, url);
  }
  const standaloneIndex = new URL('../instrumentvaerktoj/index.html', scope).href;
  assert.equal(worker.request(standaloneIndex, { mode: 'navigate' }), undefined);
  assert.equal(worker.request(new URL('../instrumentvaerktoj/sw.js', scope).href), undefined);
});

test('Interlock does not intercept sibling apps, external requests, or missing scripts', async () => {
  const worker = startWorker();
  await worker.lifecycle('install');

  assert.equal(worker.request('https://example.test/aut-software/Pipe-bend/index.html'), undefined);
  assert.equal(worker.request('https://other.test/script.js'), undefined);
  assert.equal(worker.request(`${scope}missing.js`), undefined);
  assert.equal(worker.request(`${scope}index.html`, { method: 'POST' }), undefined);
});

test('the update launcher waits for the active release', async () => {
  const worker = startWorker();
  await worker.lifecycle('install');
  let answer;
  worker.message('interlock-release', [{ postMessage(data) { answer = data; } }]);
  assert.equal(answer.app, 'interlock');
  assert.equal(answer.release, 25);
  const launcher = readFileSync(new URL('../opdater.html', import.meta.url), 'utf8');
  assert.match(launcher, /event\.data\.release >= 25\b/);
});
