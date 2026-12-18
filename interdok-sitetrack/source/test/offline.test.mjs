import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

test('the GitHub Pages manifest has a stable app identity distinct from the origin', async () => {
  const manifest = JSON.parse(await readFile(new URL('../app.webmanifest', import.meta.url), 'utf8'));
  assert.equal(new URL(manifest.id, 'https://example.test/').pathname, '/aut-software/interdok-sitetrack');
  const nb = JSON.parse(await readFile(new URL('../app.nb.webmanifest', import.meta.url), 'utf8'));
  assert.equal(nb.lang, 'nb');
  assert.equal(nb.id, manifest.id);
  assert.equal(nb.start_url, manifest.start_url);
  assert.equal(nb.scope, manifest.scope);
});

test('the installed worker serves the canonical document and rejects uncached or non-app requests', async () => {
  const scope = 'https://example.test/sitetrack/';
  const listeners = new Map();
  const cached = new Set();
  const cache = {
    addAll: async requests => requests.forEach(request => {
      assert.equal(request.redirect, 'error');
      cached.add(request.url);
    }),
    match: async url => cached.has(url) ? new Response(url) : undefined
  };
  const source = await readFile(new URL('../sw.js', import.meta.url), 'utf8');
  runInNewContext(source, {
    self: {
      registration: { scope }, skipWaiting: async () => {},
      addEventListener: (name, listener) => listeners.set(name, listener)
    },
    caches: { open: async () => cache },
    URL, Request, Response,
    fetch: async () => assert.fail('The offline test tried to use the network')
  });
  let precache;
  listeners.get('install')({waitUntil: task => { precache = task; }});
  await precache;
  // Pages uploads the repository as-is. An asset in dist/ alone would make
  // cache.addAll reject the entire install, including the previous app's update.
  for (const href of cached) {
    assert(href.startsWith(scope));
    const path = new URL(href).pathname.slice(new URL(scope).pathname.length) || 'index.html';
    const source = await readFile(new URL('../' + path, import.meta.url));
    assert(source.byteLength > 0, 'Missing file in GitHub Pages source: ' + path);
  }
  assert.equal(cached.size, 28);
  assert(cached.has(scope + '?v=19'));
  const page = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(page, /ukrypteret \.sitetrack-fil/);
  assert.doesNotMatch(page, /Wi-Fi|>Del<|id="(?:share|wifi|receive)"/i);
  assert(![...cached].some(href => /\/(wifi[^/]*|sharing)\.js/.test(href)));
  const version = page.match(/id="app-version">SiteTrack v(\d+)</)[1];
  assert(cached.has(scope + '?v=' + version), 'menu version must match the offline app');
  assert(page.includes('src="./app.js?v=' + version + '"'));
  assert(cached.has(scope + 'app.js?v=' + version));
  for (const id of ['restore', 'download-backup', 'export-report', 'team-round', 'backup-file', 'check-update', 'apply-update', 'scan-tags', 'tag-qr-picture']) {
    assert(page.includes('id="' + id + '"'), 'missing ' + id);
  }
  const stylesheet = page.match(/href="(\.\/styles\.css\?v=\d+)"/)[1];
  assert(cached.has(new URL(stylesheet, scope).href), 'offline cache must contain the stylesheet linked by the app');
  assert(cached.has(scope + 'app.webmanifest?v=8'));
  assert(cached.has(scope + 'app.nb.webmanifest?v=12'));
  assert(cached.has(scope + 'i18n.js?v=12'));
  assert(cached.has(scope + 'storage.js?v=12'));
  for (const path of ['photos.js?v=12', 'team.js?v=19', 'combine.js?v=12', 'file-import.js?v=19', 'report.js?v=13', 'report.css?v=13', 'qr-tools.js?v=19', 'tag-qr.js', 'transfer.js?v=19', 'vendor/qr.js', 'vendor/qr-decode.js', 'vendor/qr-LICENSE.txt']) {
    assert(cached.has(scope + path));
  }
  assert(cached.has(scope + 'startup.js'));
  assert(cached.has(scope + 'drawing.js?v=12'));
  assert(cached.has(scope + 'startup-sitetrack.webp'));
  assert(cached.has(scope + 'icons/bechgate-mark.png'));
  assert(cached.has(scope + 'icons/sitetrack-apple-v2.png'));
  assert(!cached.has(scope + 'index.html'));

  function request(url, mode = 'navigate', method = 'GET') {
    let response;
    listeners.get('fetch')({
      request: {url, mode, method},
      respondWith: task => { response = task; }
    });
    return response;
  }
  for (const path of ['', 'index.html', '?from=homescreen', '?intro=1']) {
    assert.equal(await (await request(scope + path)).text(), scope + '?v=19');
  }
  for (const host of ['https://example.test', 'https://interdok-sitetrack.frederikbj1995.chatgpt.site']) {
    assert.equal((await request(host + '/api/quick-share', 'cors', 'POST')).type, 'error');
  }
  assert.equal((await request('https://example.test/api/quick-share', 'same-origin', 'GET')).type, 'error');
  assert.equal((await request('https://example.test/api/quick-share?key=bad', 'same-origin', 'POST')).type, 'error');
  const photo = scope + 'startup-sitetrack.webp';
  assert.equal(await (await request(photo, 'no-cors')).text(), photo);
  for (const [url, mode, method] of [
    [scope + 'private-tags.json', 'same-origin', 'GET'],
    [scope + 'app.js?unknown', 'same-origin', 'GET'],
    [scope + 'app.js?v=19', 'same-origin', 'POST'],
    ['https://example.org/', 'cors', 'GET']
  ]) {
    assert.equal((await request(url, mode, method)).type, 'error');
  }
  cached.delete(scope + 'app.js?v=19');
  assert.equal((await request(scope + 'app.js?v=19', 'same-origin')).type, 'error');
});
