import assert from 'node:assert/strict';
import test from 'node:test';
import { makeBackup, parseTagExport, readBackup, replaceTag } from '../storage.js';

const createdAt = '2026-12-15T08:30:00.000Z';
const tags = parseTagExport(JSON.stringify({
  format: 'interdok-sitetrack', version: 1, tags: [
    {kind: 'input', tag: 'TT-204', description: 'Temperatur før køling'},
    {kind: 'output', tag: 'XV-201'}
  ]
}));
const round = {name: 'Køleanlæg 4', id: 'local-only', createdAt, tags};
const record = {
  tagKey: tags[0].key, column: 'A5', floor: '2', nearby: 'P-12', location: 'Øst for broen',
  updatedAt: createdAt,
  photos: [
    {id:'a', caption:'Nærbillede', blob:new Blob([new Uint8Array([255,216,255,217])], {type:'image/jpeg'})},
    {id:'b', caption:'Område', blob:new Blob(['abc'], {type:'image/png'})}
  ]
};

test('backup keeps original dates, UTF-8 text, image contents, types and order but no local survey ID', async () => {
  const file = makeBackup(round, [record]);
  const copy = await readBackup(file);
  assert.equal(copy.name, round.name);
  assert.equal(copy.createdAt, round.createdAt);
  assert.equal(copy.id, undefined);
  assert.deepEqual(copy.tags, tags);
  assert.equal(copy.records.length, 1);
  const { photos, ...fields } = copy.records[0];
  const { photos: originals, ...expected } = record;
  assert.deepEqual(fields, expected);
  for (const [index, source] of originals.entries()) {
    const image = photos[index];
    assert.equal(image.caption, source.caption);
    assert.equal(image.id, source.id);
    assert.equal(image.blob.type, source.blob.type);
    assert.deepEqual(await image.blob.arrayBuffer(), await source.blob.arrayBuffer());
  }
  assert.deepEqual(await makeBackup(copy, copy.records).arrayBuffer(), await file.arrayBuffer());
});

test('empty rounds can be transferred', async () => {
  const copy = await readBackup(makeBackup({...round,tags:[]}, []));
  assert.deepEqual(copy.tags, []);
  assert.deepEqual(copy.records, []);
});

test('invalid, truncated and unrelated files, duplicate records and unsafe image types are rejected', async () => {
  const file = makeBackup(round, [record]);
  for (const invalid of [
    new Blob(['{}']), new Blob(['STK1xxxx1234']), file.slice(0,-1), new Blob([file,'extra']),
    makeBackup(round, [record, record]),
    makeBackup(round, [{...record, tagKey:'input:unknown'}]),
    makeBackup(round, [{...record, photos: [{id:'evil', blob:new Blob(['<b>'], {type:'text/html'})}]}]),
    makeBackup(round, [{...record, photos:Array(7).fill(record.photos[0])}])
  ]) await assert.rejects(readBackup(invalid), { code:'invalid-backup' });
});

test('tag correction keeps order, updates the storage key and avoids collisions', () => {
  const change = replaceTag(round, tags[0].key, {kind:'output', tag:' FV-007 ',description:'Ny ventil'});
  assert.deepEqual(change.tag,{kind:'output',tag:'FV-007',key:'output:fv-007',description:'Ny ventil'});
  assert.deepEqual(change.survey.tags, [change.tag, tags[1]]);
  assert.equal(round.tags[0].tag,'TT-204');
  assert.throws(() => replaceTag(round, tags[0].key, {kind:'output',tag:'xv-201'}), {code:'duplicate-tag'});
  assert.throws(() => replaceTag(round, 'missing', tags[1]), {code:'missing-tag'});
});
