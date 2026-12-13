import assert from 'node:assert/strict';
import test from 'node:test';
import { addSurveyTag, MAX_IMPORT_BYTES, parseTagExport, tagKey } from '../storage.js';

const pack = (tags, more) => JSON.stringify({ format: 'interdok-sitetrack', version: 1, tags, ...more });

test('imports only exported tag fields and preserves source ordering', () => {
  const tags = [
    { kind: 'output', tag: ' OUT-1 ', description: ' Synthetic valve ', id: 'desktop-only' },
    { kind: 'input', tag: 'IN-1', comments: 'Desktop only', location: 'Desktop only' }
  ];
  const input = pack(tags, { sequences: [{ id: 'private' }], links: ['private'], reports: ['private'] });
  assert.deepEqual(parseTagExport('\uFEFF' + input), [
    { kind: 'output', tag: 'OUT-1', description: 'Synthetic valve', key: 'output:out-1' },
    { kind: 'input', tag: 'IN-1', description: '', key: 'input:in-1' }
  ]);
});

test('keys separate input and output and match the desktop case handling', () => {
  assert.equal(tagKey('input', '  TT-101 '), tagKey('input', 'tt-101'));
  assert.notEqual(tagKey('input', 'TT-101'), tagKey('output', 'TT-101'));
  assert.throws(() => parseTagExport(pack([{ kind: 'input', tag: 'TT-101' }, { kind: 'input', tag: 'tt-101' }])),
    { code: 'duplicate-tag' });
  assert.equal(parseTagExport(pack([{ kind: 'input', tag: 'TT-101' }, { kind: 'output', tag: 'TT-101' }])).length, 2);
});

test('rejects an empty export and validates the format, version, and tag fields', () => {
  assert.throws(() => parseTagExport('{'), { code: 'invalid-import' });
  assert.throws(() => parseTagExport(JSON.stringify({ tags: [] })), { code: 'invalid-import' });
  assert.throws(() => parseTagExport(pack([], { version: 2 })), { code: 'unsupported-version' });
  assert.throws(() => parseTagExport(pack([])), { code: 'empty-tags' });
  assert.throws(() => parseTagExport(pack([{ kind: 'sequence', tag: 'X' }])), { code: 'invalid-import' });
  assert.throws(() => parseTagExport(pack([{ kind: 'input', tag: ' ' }])), { code: 'invalid-import' });
  assert.throws(() => parseTagExport(pack([{ kind: 'input', tag: 'X', description: {} }])), { code: 'invalid-import' });
  assert.throws(() => parseTagExport('ø'.repeat(MAX_IMPORT_BYTES / 2 + 1)), { code: 'file-too-large' });
});

test('rejects invalid manual tags before touching storage', async () => {
  for (const tag of [{ kind: 'sequence', tag: 'X' }, { kind: 'input', tag: ' ' }, { kind: 'output', tag: 'X', description: {} }]) {
    await assert.rejects(addSurveyTag('round-1', tag), { code: 'invalid-tag' });
  }
});
