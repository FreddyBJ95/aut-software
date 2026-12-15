import test from 'node:test';
import assert from 'node:assert/strict';
import { sealBackup, inspectTransfer, unsealBackup, keyFromQr } from '../transfer.js';
import { makeBackup, readBackup } from '../storage.js';
import encode from '../vendor/qr.js';
import decode from '../vendor/qr-decode.js';

const date = '2026-12-15T11:30:00.000Z';
const survey = {name:'Pumpehus Øst', createdAt:date, tags:[{kind:'input',tag:'TT-101',description:'Indløb'}]};
const marks = [{tool:'arrow',color:'red',width:9,points:[15,30,5000,9000]}];
const blob = new Blob([new Uint8Array(481234).fill(87)],{type:'image/jpeg'});
const photos = [{id:'one',blob,caption:'På rørbroen',marks}];
const record = {tagKey:'input:tt-101',floor:'3',location:'Pumpe 14',updatedAt:date,photos};
const backup = makeBackup(survey, [record]);

test('a rendered transfer QR unlocks a multi-block project with tags, captions, photo bytes and editable marks', async () => {
  const {file,qr,id,secret} = await sealBackup(backup);
  assert.equal(file.type,'text/plain');
  assert.equal(file.name,'SiteTrack-' + id + '.txt');
  assert.equal((await inspectTransfer(file)).id,id);
  const raw = await file.text();
  for (const part of [secret,qr,survey.name,record.location,photos[0].caption]) assert(!raw.includes(part));
  const matrix = encode(qr,'raw',{border:4,ecc:'high'});
  const width = 640;
  const data = new Uint8ClampedArray(width * width * 4).fill(255);
  for (let y=0; y<width; y++) for (let x=0; x<width; x++) {
    if (matrix[Math.floor(y*matrix.length/width)][Math.floor(x*matrix.length/width)]) {
      const i = 4 * (y * width + x);
      data.fill(0,i,i+3);
    }
  }
  const scanned = decode({data,width,height:width});
  const key = keyFromQr(scanned,id);
  assert.equal(key,secret);
  const opened = await unsealBackup(file,key);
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

test('separate shares use different keys and mismatched codes and unencrypted backups fail closed',async () => {
  const a = await sealBackup(backup);
  const b = await sealBackup(backup);
  assert.notEqual(a.secret,b.secret);
  assert.throws(() => keyFromQr(a.qr,'WRONG'), /other-qr/);
  assert.throws(() => keyFromQr('https://example.org/',a.id), /invalid-qr/);
  await assert.rejects(unsealBackup(a.file,b.secret));
  await assert.rejects(unsealBackup(a.file,'00000'), /invalid-key/);
  await assert.rejects(inspectTransfer(backup),/invalid-file/);
  await assert.rejects(readBackup(a.file));
});

test('no partial import after a changed header, corrupted data, reordered blocks, or truncation', async () => {
  const {file,secret} = await sealBackup(backup);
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
    const {secret,file} = await sealBackup(input);
    const copy = await unsealBackup(file,secret.toLowerCase().match(/.{4}/g).join(' '));
    assert.deepEqual(await copy.arrayBuffer(),await input.arrayBuffer());
  }
});

test('cancelled processing never returns a partial file', async () => {
  const stop = fraction => { if (fraction > 0) throw new Error('cancel'); };
  await assert.rejects(sealBackup(backup,stop),/cancel/);
  const {file,secret} = await sealBackup(backup);
  await assert.rejects(unsealBackup(file,secret,stop),/cancel/);
});
