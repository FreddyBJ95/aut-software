import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectTransfer, unsealBackup } from '../transfer.js';
import { makeBackup, readBackup } from '../storage.js';

// Build legacy files only in this test. There is no QR or file sender in the app.
async function legacyFile(backup) {
  const nonce = Buffer.from(crypto.getRandomValues(new Uint8Array(8)));
  const rawKey = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw',rawKey,'AES-GCM',false,['encrypt']);
  const header = ('SITETRACK1:' + nonce.toString('hex') + ':' + backup.size.toString(16).padStart(12,'0') + '\n').toUpperCase();
  const blocks = [header];
  for (let start = 0, index = 0; start < backup.size; start += 196592, index++) {
    const iv = Buffer.alloc(12);
    nonce.copy(iv);
    iv.writeUInt32BE(index,8);
    const plain = await backup.slice(start,start + 196592).arrayBuffer();
    const block = await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:Buffer.from(header)},key,plain);
    blocks.push(Buffer.from(block).toString('base64'));
  }
  return {file:new Blob(blocks),secret:Buffer.from(rawKey).toString('hex').toUpperCase()};
}

const date = '2026-12-15T11:30:00.000Z';
const survey = {name:'Pumpehus Øst', createdAt:date, tags:[{kind:'input',tag:'TT-101',description:'Indløb'}]};
const marks = [{tool:'arrow',color:'red',width:9,points:[15,30,5000,9000]}];
const blob = new Blob([new Uint8Array(481234).fill(87)],{type:'image/jpeg'});
const photos = [{id:'one',blob,caption:'På rørbroen',marks}];
const record = {tagKey:'input:tt-101',floor:'3',location:'Pumpe 14',updatedAt:date,photos};
const backup = makeBackup(survey, [record]);

test('a legacy key opens a multi-block file with tags, captions, photo bytes and editable marks', async () => {
  const {file,secret} = await legacyFile(backup);
  assert.equal((await inspectTransfer(file)).length,backup.size);
  const opened = await unsealBackup(file,secret);
  assert.deepEqual(await opened.arrayBuffer(),await backup.arrayBuffer());
  const copy = await readBackup(opened);
  assert.equal(copy.name,survey.name);
  assert.equal(copy.tags[0].description,'Indløb');
  assert.equal(copy.records[0].floor,'3');
  const photo = copy.records[0].photos[0];
  assert.deepEqual(photo.marks,marks);
  assert.equal(photo.caption,photos[0].caption);
  assert.equal(photo.blob.size,blob.size);
});

test('legacy importer rejects incorrect keys and unencrypted files',async () => {
  const a = await legacyFile(backup);
  const b = await legacyFile(backup);
  await assert.rejects(unsealBackup(a.file,b.secret));
  await assert.rejects(unsealBackup(a.file,'00000'), /invalid-key/);
  await assert.rejects(inspectTransfer(backup),/invalid-file/);
  await assert.rejects(readBackup(a.file));
});

test('no partial import after a changed header, corrupted data, reordered blocks, or truncation', async () => {
  const {file,secret} = await legacyFile(backup);
  const raw = await file.text();
  const offset = raw.indexOf('\n') + 1;
  const block = 262144;
  const replace = n => raw.slice(0,n) + (raw[n] === 'A' ? 'B' : 'A') + raw.slice(n+1);
  const reordered = raw.slice(0,offset) + raw.slice(offset+block, offset+2*block) +
    raw.slice(offset,offset+block) + raw.slice(offset+2*block);
  for (const bad of [replace(13),replace(offset+3),replace(raw.length-5),raw.slice(0,-1),reordered,raw+'AA']) {
    await assert.rejects(unsealBackup(new Blob([bad]),secret));
  }
});

test('manual transcription and exact block boundaries preserve the original bytes', async () => {
  for (const size of [1,2,3,196591,196592,196593,393184]) {
    const input = new Blob([new Uint8Array(size).fill(9)]);
    const {secret,file} = await legacyFile(input);
    const copy = await unsealBackup(file,secret.toLowerCase().match(/.{4}/g).join(' '));
    assert.deepEqual(await copy.arrayBuffer(),await input.arrayBuffer());
  }
});

test('cancelled processing never returns a partial file', async () => {
  const stop = fraction => { if (fraction > 0) throw new Error('cancel'); };
  const {file,secret} = await legacyFile(backup);
  await assert.rejects(unsealBackup(file,secret,stop),/cancel/);
});
