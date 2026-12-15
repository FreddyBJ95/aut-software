import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { initSharing } from '../sharing.js';

test('the same QR is available before download and after returning from a file preview', async t => {
  const page = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  const nodes = new Map();
  for (const [,id,rest] of page.matchAll(/id="([\w-]+)"([^>]*)>/g)) {
    nodes.set(id, Object.assign(new EventTarget(), {
      hidden: /\bhidden\b/.test(rest), classList: { toggle() {} },
      getAttribute(name) { return this[name]; },
      removeAttribute(name) { delete this[name]; },
      showModal() { this.open = true; },
      close() { this.open = false; this.dispatchEvent(new Event('close')); }
    }));
  }
  const get = id => nodes.get(id);
  globalThis.window = new EventTarget();
  globalThis.document = Object.assign(new EventTarget(), { getElementById: get });
  t.after(() => { delete globalThis.window; delete globalThis.document; });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const canvas = get('transfer-qr');
  const pixels = [];
  canvas.getContext = () => ({ fillRect(...args) { pixels.push(args); } });
  const click = id => get(id).dispatchEvent(new Event('click'));
  const project = { survey: { name: crypto.randomUUID(), createdAt: new Date().toISOString(), tags: [] }, records: new Map() };
  const sharing = initSharing(() => project);
  await sharing.send();
  assert.equal(get('send-actions').hidden, false);
  assert.equal(get('show-code').hidden, false);
  const file = get('save-file').href;
  click('show-code');
  assert.ok(pixels.length > 1);
  const expected = pixels.slice();
  click('send-again');
  pixels.length = 0;
  click('save-file');
  assert.equal(get('send-key').hidden, false);
  window.dispatchEvent(new Event('pagehide'));
  canvas.width = 0;
  pixels.length = 0;
  window.dispatchEvent(new Event('pageshow'));
  assert.equal(get('send-dialog').open, true);
  assert.equal(get('save-file').href, file);
  assert.ok(canvas.width > 0);
  assert.deepEqual(pixels, expected);
  click('send-done');
  window.dispatchEvent(new Event('pageshow'));
  assert.equal(canvas.width, 0);
  assert.equal(get('save-file').href, undefined);
  assert.equal(get('send-secret').textContent, '');
  t.mock.timers.runAll();
});
