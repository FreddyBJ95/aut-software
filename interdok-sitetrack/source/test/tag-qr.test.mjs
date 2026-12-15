import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { TagQr } from '../tag-qr.js';
import { MAX_IMPORT_BYTES } from '../storage.js';

function encode(text) {
  const bytes = gzipSync(text);
  const hash = createHash('sha256').update(bytes).digest('hex');
  const chunks = bytes.toString('base64url').match(/.{1,600}/g);
  return chunks.map((chunk, i) => ['IDT1', hash, i + 1, chunks.length, chunk].join(':'));
}

const pack = tags => encode(JSON.stringify({ format: 'interdok-sitetrack', version: 1, tags }));
const sample = Array.from({ length: 500 }, (_, i) => ({
  kind: i % 2 ? 'input' : 'output', tag: 'DEMO-' + i, description: 'Prøve nr. ' + i
}));

test('one offline QR includes only tag fields and reuses JSON import validation', async t => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected network request'));
  const packet = new TagQr();
  packet.add(pack([{kind:'input', tag:'A', description:'ÆØÅ °C', note:'ignore'}, {kind:'output',tag:'A'}])[0]);
  assert.deepEqual(await packet.tags(), [
    {kind:'input', tag:'A', description:'ÆØÅ °C', key:'input:a'},
    {kind:'output',tag:'A',description:'',key:'output:a'}
  ]);
  const duplicate = new TagQr();
  duplicate.add(pack([{kind:'input',tag:'A'}, {kind:'input',tag:'a'}])[0]);
  await assert.rejects(duplicate.tags(), { code:'duplicate-tag' });
});

test('a looping sequence accepts any scan order, ignores repeats and keeps lists apart', async () => {
  const frames = pack(sample);
  assert(frames.length > 2);
  const packet = new TagQr();
  packet.add(frames[1]);
  packet.add(frames[1]);
  assert.equal(packet.count, 1);
  assert.equal(packet.total, frames.length);
  await assert.rejects(packet.tags(), /incomplete/);
  assert.throws(() => packet.add(pack([sample[0]])[0]), /different-list/);
  assert.throws(() => packet.add(frames[1].slice(0, -600) + 'A'.repeat(600)), /invalid-frame/);
  assert.throws(() => packet.add('ST2:project'), /invalid-frame/);
  assert.equal(packet.count, 1);
  for (const frame of frames.reverse()) packet.add(frame);
  assert.deepEqual((await packet.tags()).map(({key,...tag}) => tag), sample);
});

test('rejects invalid framing and damaged data before import', async () => {
  const packet = new TagQr();
  const prefix = 'IDT1:' + '0'.repeat(64) + ':';
  for (const suffix of ['0:1:AA', '1:241:AA', '2:1:AA', '1:2:AA', '1:1:AAAA=', '1:1:Z', '1:1:'+'A'.repeat(601)]) {
    assert.throws(() => packet.add(prefix + suffix), /invalid-frame/);
  }
  assert.equal(packet.count, 0);
  packet.add(prefix + '1:1:AAAA');
  await assert.rejects(packet.tags(), /damaged/);
});

test('the file size limit applies to inflated QR data', async () => {
  const packet = new TagQr();
  for (const code of encode(' '.repeat(MAX_IMPORT_BYTES + 1))) packet.add(code);
  await assert.rejects(packet.tags(), {code:'file-too-large'});
});
